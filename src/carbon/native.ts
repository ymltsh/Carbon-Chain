import type { CompanionKernel } from "../domain/kernel.js";
import type { Compose } from "./mail.js";

// Share YourChar's normal private session. Only delivered letters cross this boundary.
export function nativePost(kernel: CompanionKernel): Compose {
  return async ({character, id, body, delivered}) => {
    if (delivered === null) throw Error("Letter is still in transit");
    const session = await kernel.openCanonicalPrivateConversation(character);
    const text = [
      `[Private letter ${id}. Reply with one signed letter in the correspondent's language. Omit the envelope ID.]`,
      body,
    ].join("\n\n");
    // Recover a completed turn if the process stopped before queuing its reply.
    const last = kernel.store.latestContextLog(session.id);
    const same = last?.requestText === text;
    if (same && last.status === "completed" && last.reply.trim()) return last.reply;
    const result = same
      ? await kernel.retryLastMessage(session.id)
      : await kernel.sendMessage(session.id, {mode:"sms",characterId:character,text});
    if (result.status !== "completed" || result.messageType !== "assistant" || !result.reply.trim()) {
      throw Error("No completed character reply");
    }
    return result.reply;
  };
}
