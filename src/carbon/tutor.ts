// Only the profile reference is stored in post.sqlite. Transport and credentials
// stay with the existing provider registry; no role session, tools, or history.
import type { CompanionKernel } from "../domain/kernel.js";
import type { TutorChoice } from "./mail.js";

export function tutorSummary(kernel: CompanionKernel, choice: TutorChoice) {
  const envConfigured=Boolean(process.env.TUTOR_URL && process.env.TUTOR_MODEL);
  const profile=choice.mode==="profile" ? kernel.listModelApiProfiles().profiles.find(p=>p.id===choice.profileId) : undefined;
  return {...choice,envConfigured,available:choice.mode==="env"?envConfigured:
    Boolean(profile?.enabled && !["missing","revoked"].includes(profile.credentialStatus)),
    label:choice.mode==="env"?"环境变量":choice.mode==="off"?"已关闭":profile?.name??"所选模型已不存在"};
}

export async function checkDraft(kernel: CompanionKernel, choice: TutorChoice, draft: string): Promise<string> {
  if(choice.mode==="env"){
    const {check}=await import(new URL("../../../carbon/tutor.mjs",import.meta.url).href);
    return check(draft);
  }
  if(choice.mode!=="profile")throw Error("Tutor disabled");
  const config=kernel.store.getRawModelApiProfile(choice.profileId);
  if(!config?.enabled||!kernel.modelProviders.isConfigured(config))throw Error("Tutor unavailable");
  const reply=await kernel.modelProviders.complete(config,{
    systemPrompt:"用中文简要解释来稿中的外语语法错误，逐条给出原文和最小修改。保留作者语气。只批改，不代写回信。",
    messages:[{role:"user",content:draft,timestamp:Date.now()}]
  },{signal:AbortSignal.timeout(30000),maxRetries:0});
  const text=reply.content.filter(p=>p.type==="text").map(p=>p.text).join("\n").trim();
  if(!text||reply.stopReason==="error"||reply.stopReason==="aborted")throw Error("Tutor unavailable");
  return text;
}
