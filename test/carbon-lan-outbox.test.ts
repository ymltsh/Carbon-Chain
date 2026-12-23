import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { Mailbox } from "../src/carbon/mail.js";
import { letterRoutes } from "../src/carbon/web.js";
import type { CompanionKernel } from "../src/domain/kernel.js";
import { LocalControlPlaneRequestError } from "../src/http/local-control-plane.js";

test("LAN queue survives restart; exact approvals alone enter delivery, and retries never duplicate",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"carbon-lan-outbox-")),path=join(dir,"post.sqlite");
  let box=new Mailbox(path);
  t.after(()=>{box.close();rmSync(dir,{recursive:true,force:true});});
  const id=randomUUID(),body="  письмо для А  ";
  assert.deepEqual(box.enqueueLan("a",id,body,10),{status:"pending"});
  assert.deepEqual(box.enqueueLan("a",id.toUpperCase(),body,11),{status:"pending"});
  assert.deepEqual(box.enqueueLan("a",id,body+"!",12),{error:"conflict"});
  // Across characters the receipt is independently scoped.
  assert.deepEqual(box.enqueueLan("b",id,"for B",13),{status:"pending"});
  await box.step("a",async()=>{throw Error("pending LAN letter was composed")},2,()=>20);
  assert.deepEqual(box.visible("a","user"),[]);
  box.close();box=new Mailbox(path);
  assert.equal(box.pendingLan().length,2);
  assert.deepEqual(box.decideLan("a",id,"approved",30,10),{status:"approved"});
  assert.deepEqual(box.decideLan("a",id,"approved",31,10),{status:"approved"});
  assert.deepEqual(box.decideLan("a",id,"rejected",32,10),{error:"conflict"});
  assert.equal(box.visible("a","user").length,1);
  assert.equal(box.visible("a","user")[0].body,body);
  assert.equal(box.visible("a","user")[0].due,40);
  assert.deepEqual(box.lanDelivered("a",39),[]);
  assert.deepEqual(box.decideLan("b",id,"rejected",33,10),{status:"rejected"});
  assert.deepEqual(box.visible("b","user"),[]);
  box.close();box=new Mailbox(path);
  assert.deepEqual(box.enqueueLan("a",id,body,100),{status:"approved"});
  assert.deepEqual(box.enqueueLan("b",id,"for B",100),{status:"rejected"});
  assert.equal(box.pendingLan().length,0);
  let calls=0;
  await box.step("a",async letter=>{calls++;assert.equal(letter.body,body);return "reply A"},10,()=>40);
  assert.equal(calls,1);
  assert.equal(box.lanDelivered("a",40).length,1);
  assert.equal(box.lanDelivered("b",40).length,0);
  await box.step("a",async()=>{throw Error("duplicate reply")},10,()=>50);
  assert.deepEqual(box.lanDelivered("a",50).map(l=>l.body),["reply A",body]);
});

test("LAN queue rejects malformed receipts, empty or oversized text, and caps pending requests without breaking replay",t=>{
  const box=new Mailbox(":memory:");t.after(()=>box.close());
  assert.deepEqual(box.enqueueLan("a","-".repeat(36),"letter",1),{error:"invalid"});
  assert.deepEqual(box.enqueueLan("a",randomUUID(),"  \n ",1),{error:"invalid"});
  assert.deepEqual(box.enqueueLan("a",randomUUID(),"x".repeat(12001),1),{error:"invalid"});
  const ids=Array.from({length:20},()=>randomUUID());
  for(const id of ids)assert.deepEqual(box.enqueueLan("a",id,"x",1),{status:"pending"});
  assert.deepEqual(box.enqueueLan("a",randomUUID(),"blocked",1),{error:"full"});
  assert.deepEqual(box.enqueueLan("a",ids[0],"x",1),{status:"pending"});
  for(let i=0;i<20;i++)assert.deepEqual(box.enqueueLan("b",randomUUID(),"x",1),{status:"pending"});
  for(let i=0;i<10;i++)assert.deepEqual(box.enqueueLan("c",randomUUID(),"x",1),{status:"pending"});
  assert.deepEqual(box.enqueueLan("d",randomUUID(),"blocked",1),{error:"full"});
  assert.equal(box.pendingLan().length,50);
  assert.deepEqual(box.decideLan("a",ids[0],"rejected",2,0),{status:"rejected"});
  assert.deepEqual(box.enqueueLan("d",randomUUID(),"replacement",3),{status:"pending"});
});

test("LAN projection excludes future mail and local secrets; review requires local origin and cookie",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"carbon-lan-http-"));
  const box=new Mailbox(join(dir,"post.sqlite"));
  const now=Date.now();
  box.post({id:"delivered",character:"a",sender:"character",body:"visible",sent:now-100,due:now-100});
  box.post({id:"future",character:"a",sender:"character",body:"not released",sent:now,due:now+3600000});
  box.post({id:"b",character:"b",sender:"character",body:"for B",sent:now-100,due:now-100});
  box.deliver(now);box.close();
  let roles=[{id:"a",name:"A",soulMarkdown:"private A"},{id:"b",name:"B",soulMarkdown:"private B"}];
  const kernel={store:{stateDir:dir},listCharacters:()=>roles} as unknown as CompanionKernel;
  const routes=letterRoutes(kernel);
  const server=createServer(async (req,res)=>{
    try{if(!await routes.handle(req,res)){res.writeHead(404);res.end();}}
    catch(e){
      res.writeHead(e instanceof LocalControlPlaneRequestError?e.status:500);
      res.end();
    }
  }).listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(async ()=>{server.close();server.closeAllConnections();await once(server,"close");routes.close();rmSync(dir,{recursive:true,force:true});});
  const addr=server.address();assert.ok(addr&&typeof addr==="object");const origin="http://127.0.0.1:"+addr.port;
  const get=(suffix:string,headers:Record<string,string>={})=>fetch(origin+suffix,{headers});
  const id=randomUUID(),otherId=randomUUID(),body="<script>not markup</script>";
  assert.equal(routes.remoteMailbox.snapshot("missing"),null);
  assert.deepEqual(routes.remoteMailbox.snapshot()?.characters,[{id:"a",name:"A"},{id:"b",name:"B"}]);
  assert.deepEqual(routes.remoteMailbox.snapshot()?.letters,[]);
  assert.deepEqual(routes.remoteMailbox.snapshot("a")?.letters.map(l=>l.body),["visible"]);
  assert.deepEqual(routes.remoteMailbox.submit("missing",id,"text"),{error:"unknown-character"});
  assert.deepEqual(routes.remoteMailbox.submit("a",id,body),{status:"pending"});
  assert.deepEqual(routes.remoteMailbox.submit("b",otherId,"another"),{status:"pending"});
  assert.deepEqual(routes.remoteMailbox.snapshot("a")?.submissions.map(s=>s.body),[body]);
  assert.deepEqual(routes.remoteMailbox.snapshot("b")?.submissions.map(s=>s.body),["another"]);
  const list="/mail/lan-review/requests";
  assert.equal((await get(list,{Origin:"https://attacker.invalid"})).status,403);
  assert.equal((await get(list,{"X-Forwarded-For":"192.168.1.100"})).status,403);
  assert.equal((await get(list,{"sec-fetch-site":"cross-site"})).status,403);
  const page=await get("/mail/lan-review");
  assert.equal(page.status,200);
  assert.match(page.headers.get("content-security-policy")||"",/frame-ancestors 'none'/);
  const html=await page.text();
  assert.ok(!html.includes(body));assert.match(html,/textContent=row\.body/);
  const cookie=page.headers.get("set-cookie")?.split(";")[0];assert.ok(cookie);
  const pending=await (await get(list)).json() as {submissions:{name:string,body:string}[]};
  assert.deepEqual(pending.submissions.map(s=>[s.name,s.body]),[["A",body],["B","another"]]);
  const approve=(character:string,receipt:string,name:string,headers:Record<string,string>={},decision="approved")=>
    fetch(origin+list,{method:"POST",headers:{"Content-Type":"application/json",Origin:origin,...headers},body:JSON.stringify({character,id:receipt,expectedName:name,decision})});
  assert.equal((await approve("a",id,"A")).status,403);
  assert.equal((await approve("a",id,"A",{Cookie:cookie,Origin:"http://evil.invalid"})).status,403);
  assert.equal((await approve("a",id,"A",{Cookie:cookie,"X-Forwarded-Proto":"https"})).status,403);
  assert.equal((await approve("a",id,"wrong name",{Cookie:cookie})).status,409);
  assert.equal((await approve("a",id,"A",{Cookie:cookie})).status,200);
  assert.equal((await approve("a",id,"A",{Cookie:cookie})).status,200);
  roles=roles.filter(r=>r.id!=="b");
  assert.equal((await approve("b",otherId,"B",{Cookie:cookie})).status,409);
  assert.equal((await approve("b",otherId,"",{Cookie:cookie},"rejected")).status,200);
  // Approving creates one native queue entry; remote reads still hide it until delivery.
  assert.equal(routes.remoteMailbox.snapshot("a")?.submissions[0].status,"approved");
  assert.deepEqual(routes.remoteMailbox.snapshot("a")?.letters.map(l=>l.body),["visible"]);
  const check=new Mailbox(join(dir,"post.sqlite"));
  assert.deepEqual(check.visible("a","user").filter(l=>l.sender==="user").map(l=>l.body),[body]);check.close();
});
