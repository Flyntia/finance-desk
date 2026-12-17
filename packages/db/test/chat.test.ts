import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chatColleagues, chatFile, chatMessages, chatThreads, chatUnread, openDirectChat, openStudioChat, sendChatMessage, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const id = (userId: string, role: TenantIdentity["role"], org = ORG_A): TenantIdentity => ({ userId, organizationId: org, role });
const a1 = id(U.advisor1A, "advisor"), a2 = id(U.advisor2A, "advisor"), owner = id(U.ownerA, "owner"), viewer = id(U.viewerA, "viewer"), b = id(U.advisorB, "advisor", ORG_B);
let db: SqlClient & { close(): Promise<void> };
const as = <T>(who: TenantIdentity, fn: (d: SqlClient) => Promise<T>) => withTenant(db, who, fn);
const KEY = `${ORG_A}/${"c".repeat(64)}.pdf`;
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => db.close());

describe("chat among advisors", () => {
  let t = "";
  it("one-to-one: both see it, with unread count and the file; nobody else does", async () => {
    expect((await as(a1, chatColleagues)).map((c) => c.id)).toContain(U.advisor2A);
    expect((await as(a1, chatColleagues)).map((c) => c.id)).not.toContain(U.inactiveA);
    t = await as(a1, (d) => openDirectChat(d, U.advisor2A));
    expect(await as(a2, (d) => openDirectChat(d, U.advisor1A))).toBe(t); // same conversation from both sides
    await as(a1, (d) => sendChatMessage(d, t, "Ti giro la proposta", { key: KEY, name: "Proposta.pdf", mime: "application/pdf", size: 1234 }));
    const th = (await as(a2, chatThreads)).find((x) => x.id === t)!;
    expect(th).toMatchObject({ kind: "direct", unread: 1, lastText: "Ti giro la proposta" });
    expect((await as(a2, chatUnread)).latest).toMatchObject({ threadId: t, text: "Ti giro la proposta" });
    const msgs = (await as(a2, (d) => chatMessages(d, t)))!;
    expect(msgs.messages[0]).toMatchObject({ mine: false, file: { name: "Proposta.pdf" } });
    const mid = msgs.messages[0]!.id;
    expect(await as(a2, (d) => chatFile(d, mid))).toMatchObject({ key: KEY });
    expect(await as(owner, (d) => chatMessages(d, t))).toBeNull();
    expect(await as(owner, (d) => chatFile(d, mid))).toBeNull();
    expect(await as(b, (d) => chatFile(d, mid))).toBeNull();
  });
  it("reading clears the unread count", async () => {
    await as(a2, (d) => d.query("UPDATE chat_members SET last_read_at = now() WHERE thread_id = $1 AND user_id = app_current_user_id()", [t]));
    expect((await as(a2, chatUnread)).total).toBe(0);
  });
  it("cannot write into others' conversations, as someone else, or attach another firm's file", async () => {
    await expect(as(owner, (d) => sendChatMessage(d, t, "intruso"))).rejects.toThrow(/row-level security/);
    await expect(as(a1, (d) => d.query("INSERT INTO chat_messages (thread_id, organization_id, sender_id, body) VALUES ($1, $2, $3, 'x')", [t, ORG_A, U.advisor2A]))).rejects.toThrow(/row-level security/);
    await expect(as(a1, (d) => sendChatMessage(d, t, "", { key: `${ORG_B}/${"c".repeat(64)}.pdf`, name: "x.pdf", mime: "application/pdf", size: 1 }))).rejects.toThrow(/row-level security/);
    await expect(as(a1, (d) => d.query("UPDATE chat_messages SET body = 'x'"))).rejects.toThrow(/permission denied/);
    await expect(as(a1, (d) => d.query("UPDATE chat_members SET last_read_at = now() - interval '9 days' WHERE user_id = $1", [U.advisor2A]))).resolves.toBeTruthy();
    expect((await as(a2, chatUnread)).total).toBe(0); // the update above touched no row of others
    await expect(as(a1, (d) => openDirectChat(d, U.advisorB))).rejects.toThrow(/not in this firm/);
    await expect(as(a1, (d) => openDirectChat(d, U.advisor1A))).rejects.toThrow(/yourself/);
  });
  it("the firm group includes every active member; a read-only member can read but not write", async () => {
    const g = await as(viewer, openStudioChat);
    await as(owner, (d) => sendChatMessage(d, g, "Riunione lunedì alle 9"));
    expect((await as(a1, chatThreads)).find((x) => x.id === g)).toMatchObject({ kind: "group", title: "Tutto lo studio", unread: 1 });
    await expect(as(viewer, (d) => sendChatMessage(d, g, "ok"))).rejects.toThrow(/row-level security/);
    expect((await as(b, chatThreads)).find((x) => x.id === g)).toBeUndefined();
  });
});
