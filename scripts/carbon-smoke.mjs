import { nativePost } from "../dist/src/carbon/native.js";
// Exercise the real provider transport against a local OpenAI-compatible fixture.
import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { CompanionKernel } from "../dist/src/domain/kernel.js";
import { Mailbox } from "../dist/src/carbon/mail.js";

let request;
const server = createServer(async (req,res)=>{
  let body="";
  for await(const chunk of req) body+=chunk;
  request=JSON.parse(body);
  const base={id:"test",model:"local",created:1};
  const content="Dear Lin, I heard the piano today.";
  if(request.stream){
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    const chunk={...base,object:"chat.completion.chunk",choices:[{index:0,delta:{role:"assistant",content},finish_reason:"stop"}]};
    res.end("data: "+JSON.stringify(chunk)+"\n\ndata: [DONE]\n\n");
  } else {
    res.writeHead(200,{"Content-Type":"application/json"});
    res.end(JSON.stringify({...base,object:"chat.completion",choices:[{index:0,message:{role:"assistant",content},finish_reason:"stop"}]}));
  }
});
server.listen(0,"127.0.0.1");
await once(server,"listening");
const kernel=new CompanionKernel({stateDir:false,startScheduler:false,startWorldCoordinator:false,startPrivateInboxCoordinator:false});
const mail=new Mailbox(":memory:");
try {
  kernel.patchModelApiConfig({enabled:true,baseUrl:"http://127.0.0.1:"+server.address().port+"/v1",model:"local",temperature:0});
  const {id:character}=kernel.createCharacter({name:"Eleanor",soulMarkdown:"Music student"});
  mail.post({character,id:"a",body:"Concert",sent:1,due:2,sender:"user"});
  mail.post({character,id:"b",body:"Not yet visible",sent:1,due:20,sender:"user"});
  await mail.step(character,nativePost(kernel),2,()=>3);
  assert.match(JSON.stringify(request),/Concert/);
  assert.doesNotMatch(JSON.stringify(request),/Not yet visible/);
  mail.deliver(5);
  assert.match(mail.visible(character,"user").at(-1).body,/piano/);
  console.log("PASS: Carbon Chain → local model → delivered letter");
} finally {
  server.close();
  kernel.dispose();
  mail.close();
}
