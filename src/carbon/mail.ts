import { DatabaseSync } from "node:sqlite";

export type Letter = {
  id: string; character: string; sender: "user" | "character"; body: string;
  sent: number; due: number; delivered: number | null;
};
export type TutorChoice = { mode: "env" | "off" } | { mode: "profile"; profileId: string };
export type Compose = (letter: Letter) => Promise<string>;

export class Mailbox {
  private db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS letters(
        id TEXT PRIMARY KEY NOT NULL, character TEXT NOT NULL,
        sender TEXT NOT NULL CHECK(sender IN ('user','character')),
        body TEXT NOT NULL, sent INTEGER NOT NULL, due INTEGER NOT NULL CHECK(due>=sent),
        delivered INTEGER CHECK(delivered>=due));
      CREATE INDEX IF NOT EXISTS transit ON letters(due) WHERE delivered IS NULL;
      CREATE INDEX IF NOT EXISTS thread ON letters(character,sent);
      CREATE TABLE IF NOT EXISTS carbon_tutor(
        singleton INTEGER PRIMARY KEY CHECK(singleton=1), mode TEXT NOT NULL CHECK(mode IN ('env','off','profile')),
        profile_id TEXT, CHECK((mode='profile')=(profile_id IS NOT NULL)));
    `);
  }
  close() { this.db.close(); }

  post(l: Omit<Letter, "delivered">) {
    if (!l.id || !l.character || !l.body.trim() || !Number.isSafeInteger(l.sent)
      || !Number.isSafeInteger(l.due) || l.due < l.sent) throw Error("Invalid letter");
    return this.db.prepare(`INSERT INTO letters VALUES(?,?,?,?,?,?,NULL)
      ON CONFLICT(id) DO NOTHING`).run(l.id,l.character,l.sender,l.body,l.sent,l.due).changes;
  }

  tutorChoice(): TutorChoice {
    const row = this.db.prepare("SELECT mode,profile_id FROM carbon_tutor WHERE singleton=1").get();
    if (row?.mode === "profile") return {mode:"profile",profileId:String(row.profile_id)};
    return {mode:row?.mode === "off" ? "off" : "env"};
  }

  setTutorChoice(choice: TutorChoice) {
    this.db.prepare("INSERT OR REPLACE INTO carbon_tutor VALUES (1,?,?)")
      .run(choice.mode,choice.mode==="profile" ? choice.profileId : null);
  }

  // A retry may repeat a committed request, not silently confirm different text.
  submitUser(letter: Omit<Letter,"delivered"|"sender">): "created" | "replayed" | "conflict" {
    if (this.post({...letter,sender:"user"})) return "created";
    const original = this.db.prepare("SELECT character,sender,body FROM letters WHERE id=?").get(letter.id);
    return original?.sender==="user" && original.character===letter.character && original.body===letter.body
      ? "replayed" : "conflict";
  }

  deliver(now: number) {
    return this.db.prepare("UPDATE letters SET delivered=? WHERE delivered IS NULL AND due<=?")
      .run(now, now).changes;
  }

  visible(character: string, viewer: Letter["sender"]) {
    return this.db.prepare(`SELECT * FROM letters WHERE character=?
      AND (sender=? OR delivered IS NOT NULL)
      ORDER BY CASE WHEN sender=? THEN sent ELSE delivered END, due, rowid`)
      .all(character,viewer,viewer) as Letter[];
  }

  // The delivered user letter itself is the durable job. A unique reply key
  // makes crashes after posting safe, even if generation runs twice.
  async step(character: string, compose: Compose, delay: number, clock = Date.now) {
    this.deliver(clock());
    const next = this.db.prepare(`SELECT * FROM letters l WHERE character=?
      AND sender='user' AND delivered IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM letters WHERE id='reply:' || l.id)
      ORDER BY due,rowid LIMIT 1`).get(character);
    if (!next) return;
    const target = next as Letter;
    const body = await compose(target);
    const sent = clock();
    this.post({ id: "reply:"+target.id, character, sender:"character", body, sent, due:sent+delay });
  }
}
