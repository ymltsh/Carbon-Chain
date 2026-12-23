import { nativePost } from "../dist/src/carbon/native.js";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { mkdirSync } from "node:fs";
import { Mailbox } from "../dist/src/carbon/mail.js";
import { CompanionKernel } from "../dist/src/domain/kernel.js";
import { createTestRuntime } from "../dist/src/testing/index.js";

const [command, id, ...args] = process.argv.slice(2);
const demo = command === "demo";
const statePath = process.env.CARBON_STATE_DIR ?? process.env.YOURCHAR_STATE_DIR ?? ".carbon";
if (!statePath.trim()) throw Error("State directory is set but empty");
const dir = resolve(statePath);
if (!demo) mkdirSync(dir,{recursive:true,mode:0o700});
const mail = new Mailbox(demo ? ":memory:" : join(dir,"post.sqlite"));
const delay = Number(process.env.CARBON_DELAY_SECONDS ?? 30)*1000;
if (!Number.isSafeInteger(delay) || delay<0) throw Error("Invalid delay");
let kernel;
try {
  if (demo) {
    kernel = createTestRuntime({initialModelResponses:[{kind:"assistant_text",text:"Dear Lin, I would miss your playing. What made you want to withdraw?\nEleanor"}]}).kernel;
    const {id:character} = kernel.createCharacter({name:"Eleanor",soulMarkdown:"A composition student."});
    mail.post({id:"1", character, sender:"user", body:"I may withdraw from the competition.",sent:9,due:20});
    mail.post({id:"2", character, sender:"character", body:"Lin, they finally fixed the piano!\nEleanor",sent:14,due:16});
    mail.deliver(16);
    console.log("16:00 · Eleanor 所知", mail.visible(character,"character").map(l=>l.body));
    await mail.step(character,nativePost(kernel),2,()=>20);
    mail.deliver(22);
    console.log("22:00 · Lin 的信箱（模拟模型）",mail.visible(character,"user").map(l=>l.body));
  } else if (command === "show" && id) {
    mail.deliver(Date.now());
    for (const l of mail.visible(id,"user")) console.log(l.sender,l.delivered?"已送达":"在途",l.body);
  } else if (["list","send","tick"].includes(command)) {
    kernel = new CompanionKernel({stateDir:dir,startScheduler:false,startWorldCoordinator:false,startPrivateInboxCoordinator:false});
    if (command==="list") console.table(kernel.listCharacters().map(({id,name})=>({id,name})));
    else {
      if (!id) throw Error("Missing character ID");
      kernel.getCharacter(id);
      if (command==="send") {
        const sent=Date.now();
        mail.post({id:randomUUID(),character:id,sender:"user",body:args.join(" "),sent,due:sent+delay});
        console.log("已寄出");
      } else await mail.step(id,nativePost(kernel),delay);
    }
  } else throw Error("Use demo | list | send ID text | tick ID | show ID");
} finally {
  mail.close();
  kernel?.dispose();
}
