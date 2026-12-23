import { nativePost } from "../src/carbon/native.js";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mailbox, type Letter } from "../src/carbon/mail.js";
import { createTestRuntime } from "../src/testing/index.js";

const first = { id:"lin", sender:"user", character:"E", body:"Competition", sent:1, due:20 } as const;
test("crossed post, restart, late delivery, isolated recipients and no duplicates", t => {
  const dir = mkdtempSync(join(tmpdir(), "cc-"));
  const path = join(dir,"letters.sqlite");
  let m = new Mailbox(path);
  t.after(() => { m.close(); rmSync(dir,{recursive:true}); });
  m.post(first);
  m.post({...first,id:"piano",sender:"character",body:"Piano",sent:5,due:10});
  m.post({...first,id:"other",character:"C",due:2});
  m.deliver(10);
  const ids = (side: Letter["sender"]) => m.visible("E",side).map(l => l.id);
  assert.deepEqual(ids("character"), ["piano"]);
  assert.deepEqual(ids("user"), ["lin","piano"]);
  m.close();
  m = new Mailbox(path);
  assert.equal(m.deliver(30),1);
  assert.equal(m.deliver(30),0);
  assert.deepEqual(ids("character"),["piano","lin"]);
  assert.throws(() => m.post({...first,id:"bad",due:0}));
});

test("retry failed generation, preserve the first successful reply", async t => {
  const m = new Mailbox(":memory:");
  t.after(()=>m.close());
  m.post(first);
  await assert.rejects(m.step("E",async()=>{ throw Error("offline"); },10,()=>20));
  await Promise.all(["A","B"].map(body=>m.step("E", async()=>body,10,()=>21)));
  assert.equal(m.visible("E","user").length,1);
  assert.equal(m.deliver(31),1);
  assert.equal(m.visible("E","user").length,2);
});

test("YourChar character model replies only after delivery", async t => {
  const r = createTestRuntime({initialModelResponses:[{kind:"assistant_text", text:"Dear Lin, the piano is fixed. Eleanor"}]});
  const m = new Mailbox(":memory:");
  t.after(()=>{m.close();r.kernel.dispose();});
  const {id} = r.kernel.createCharacter({name:"Eleanor", soulMarkdown:"Music student"});
  const fact = r.kernel.memoryLifecycle.propose({
    realm:"reality", type:"preference", key:"music.oboe", content:"Lin plays oboe-741.",
    sourceSessionId:"control-plane", sourceMessageId:"previous", idempotencyKey:"prior-fact"
  });
  r.kernel.confirmMemory(fact.id);
  m.post({...first,character:id});
  m.post({...first,character:id,id:"later",body:"secret-in-transit",due:40});
  const compose = nativePost(r.kernel);
  await m.step(id,compose,10,()=>19);
  assert.equal(m.visible(id,"character").length,0);
  await m.step(id,compose,10,()=>20);
  const request = JSON.stringify(r.model.requests[0]);
  assert.match(request,/Music student/);
  assert.match(request,/Competition/);
  assert.match(request,/oboe-741/);
  assert.doesNotMatch(request,/secret-in-transit/);
  const session = await r.kernel.openCanonicalPrivateConversation(id);
  assert.match(r.kernel.store.latestContextLog(session.id)!.reply,/piano/);
  const before = r.model.requests.length;
  const delivered = m.visible(id,"character").find(l => l.id === first.id)!;
  assert.match(await compose(delivered), /piano/);
  assert.equal(r.model.requests.length,before);
  assert.equal(m.visible(id,"user").length,2);
  m.deliver(30);
  assert.match(m.visible(id,"user")[2].body,/piano/);
});

test("persist tutor choice and distinguish exact send replay from conflicting text", t => {
  const dir=mkdtempSync(join(tmpdir(),"cc-choice-"));
  const path=join(dir,"post.sqlite");let m=new Mailbox(path);
  t.after(()=>{m.close();rmSync(dir,{recursive:true})});
  assert.deepEqual(m.tutorChoice(),{mode:"env"});
  m.setTutorChoice({mode:"profile",profileId:"coach"});
  assert.equal(m.submitUser(first),"created");
  m.close();m=new Mailbox(path);
  assert.deepEqual(m.tutorChoice(),{mode:"profile",profileId:"coach"});
  assert.equal(m.submitUser({...first,sent:4,due:22}),"replayed");
  assert.equal(m.submitUser({...first,body:"Different text"}),"conflict");
  assert.equal(m.visible("E","user")[0].body,first.body);
  m.setTutorChoice({mode:"off"});assert.deepEqual(m.tutorChoice(),{mode:"off"});
});
