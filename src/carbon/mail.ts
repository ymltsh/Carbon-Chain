import { DatabaseSync } from "node:sqlite";

export type Letter = {
  id: string; character: string; sender: "user" | "character"; body: string;
  sent: number; due: number; delivered: number | null;
};
export type TutorChoice = { mode: "env" | "off" } | { mode: "profile"; profileId: string };
export type LanSubmissionStatus = "pending" | "approved" | "rejected";
export type LanSubmission = {
  id: string; character: string; body: string; status: LanSubmissionStatus;
  created: number; decided: number | null;
};
export type LanSubmitResult = {status: LanSubmissionStatus} | {error:"invalid"|"unknown-character"|"conflict"|"full"};
export type LanDecisionResult = {status: LanSubmissionStatus} | {error:"unknown"|"conflict"};
export type RemoteMailbox = {
  snapshot(character?:string): {
    characters:{id:string,name:string}[], character:string|null,
    letters:Letter[], submissions:LanSubmission[]
  } | null;
  submit(character:string,id:string,body:string):LanSubmitResult;
};
export const lanUuid=(id:unknown): id is string => typeof id==="string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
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
      CREATE TABLE IF NOT EXISTS carbon_lan_outbox(
        character TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
        created INTEGER NOT NULL, decided INTEGER,
        CHECK ((status='pending') = (decided IS NULL)),
        PRIMARY KEY(character,id));
      CREATE INDEX IF NOT EXISTS carbon_lan_review ON carbon_lan_outbox(status,created);
      CREATE INDEX IF NOT EXISTS carbon_lan_character ON carbon_lan_outbox(character,created);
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

  // LAN clients may only create pending submissions; creation never touches
  // the native-delivery queue. Keep decided receipts durable for idempotency.
  enqueueLan(character:string,id:string,body:string,now:number):LanSubmitResult {
    if(!character||!lanUuid(id)||typeof body!=="string"||!body.trim()||body.length>12000||
      !Number.isSafeInteger(now))return {error:"invalid"};
    id=id.toLowerCase();
    this.db.exec("BEGIN IMMEDIATE");
    try{
      const original = this.db.prepare("SELECT body,status FROM carbon_lan_outbox WHERE character=? AND id=?")
        .get(character,id);
      let result:LanSubmitResult;
      if(original)result=original.body===body ? {status:original.status as LanSubmissionStatus} : {error:"conflict"};
      else{
        const count=this.db.prepare("SELECT count(*) AS n, count(CASE WHEN character=? THEN 1 END) AS perRole FROM carbon_lan_outbox WHERE status='pending'").get(character);
        if(Number(count?.n)>=50||Number(count?.perRole)>=20)result={error:"full"};
        else {
          this.db.prepare("INSERT INTO carbon_lan_outbox VALUES(?,?,?,'pending',?,NULL)").run(character,id,body,now);
          result={status:"pending"};
        }
      }
      this.db.exec("COMMIT");return result;
    }catch(e){this.db.exec("ROLLBACK");throw e;}
  }

  pendingLan() {
    return this.db.prepare("SELECT * FROM carbon_lan_outbox WHERE status='pending' ORDER BY created,rowid LIMIT 50").all() as LanSubmission[];
  }

  lanSubmissions(character:string){
    return this.db.prepare("SELECT * FROM carbon_lan_outbox WHERE character=? ORDER BY created DESC,rowid DESC LIMIT 100").all(character) as LanSubmission[];
  }

  lanDelivered(character:string,now:number){
    // Only already-delivered text is exposed, not future reply contents or
    // local drafts. A mailbox snapshot does not perform delivery or model work.
    return this.db.prepare("SELECT * FROM letters WHERE character=? AND delivered IS NOT NULL AND delivered<=? ORDER BY delivered DESC,rowid DESC LIMIT 200")
      .all(character,now) as Letter[];
  }

  decideLan(character:string,id:string,decision:"approved"|"rejected",now:number,delay:number):LanDecisionResult {
    this.db.exec("BEGIN IMMEDIATE");
    try{
      const entry=this.db.prepare("SELECT * FROM carbon_lan_outbox WHERE character=? AND id=?").get(character,id) as LanSubmission|undefined;
      let result:LanDecisionResult;
      if(!entry)result={error:"unknown"};
      else if(entry.status!=="pending")result=entry.status===decision?{status:entry.status}:{error:"conflict"};
      else {
        // Local letter IDs use character + ':' + UUID. Their independent
        // namespace cannot collide with this receipt's reserved LAN prefix.
        if(decision==="approved"&&this.submitUser({
          id:"lan:"+character+":"+id, character, body:entry.body,sent:now,due:now+delay
        })==="conflict")result={error:"conflict"};
        else{
          this.db.prepare("UPDATE carbon_lan_outbox SET status=?,decided=? WHERE character=? AND id=?")
            .run(decision,now,character,id);
          result={status:decision};
        }
      }
      this.db.exec("COMMIT");return result;
    }catch(e){this.db.exec("ROLLBACK");throw e;}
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
