import type { SqlClient } from "./index.ts";

export interface ChatThread { id: string; kind: "direct" | "group"; title: string; lastAt: string | null; lastText: string | null; unread: number }
export interface ChatMessage {
  id: string; senderId: string; sender: string; mine: boolean; body: string; createdAt: string;
  file: { name: string; mime: string; size: number } | null;
}
export interface ChatFile { key: string; name: string; mime: string }

const preview = (body: string, file: string | null) => (body ? body.slice(0, 90) : file ? `📎 ${file}` : "");

/** Colleagues of the same firm (for starting a conversation). */
export async function chatColleagues(d: SqlClient): Promise<{ id: string; name: string }[]> {
  return (await d.query<{ user_id: string; display_name: string }>("SELECT * FROM app_chat_colleagues()")).rows.map((r) => ({ id: r.user_id, name: r.display_name }));
}
export async function openDirectChat(d: SqlClient, otherUserId: string): Promise<string> {
  return (await d.query<{ id: string }>("SELECT app_chat_direct($1) AS id", [otherUserId])).rows[0]!.id;
}
export async function openStudioChat(d: SqlClient): Promise<string> {
  return (await d.query<{ id: string }>("SELECT app_chat_studio() AS id")).rows[0]!.id;
}

/** The user's conversations, most recent first, with unread counts (RLS: own conversations only). */
export async function chatThreads(d: SqlClient): Promise<ChatThread[]> {
  const names = new Map((await d.query<{ user_id: string; display_name: string }>("SELECT * FROM app_chat_names()")).rows.map((r) => [r.user_id, r.display_name]));
  const rows = (await d.query<{ id: string; kind: "direct" | "group"; title: string | null; other: string | null; last_at: string | null; body: string | null; file_name: string | null; unread: number }>(
    `SELECT t.id, t.kind, t.title,
            (SELECT o.user_id FROM chat_members o WHERE o.thread_id = t.id AND o.user_id <> app_current_user_id() LIMIT 1) AS other,
            l.created_at::text AS last_at, l.body, l.file_name,
            (SELECT count(*)::int FROM chat_messages x WHERE x.thread_id = t.id AND x.sender_id <> app_current_user_id() AND x.created_at > me.last_read_at) AS unread
       FROM chat_threads t JOIN chat_members me ON me.thread_id = t.id AND me.user_id = app_current_user_id()
       LEFT JOIN LATERAL (SELECT body, file_name, created_at FROM chat_messages m WHERE m.thread_id = t.id ORDER BY created_at DESC LIMIT 1) l ON TRUE
      ORDER BY coalesce(l.created_at, t.created_at) DESC`)).rows;
  return rows.map((r) => ({
    id: r.id, kind: r.kind, title: r.kind === "group" ? (r.title ?? "Gruppo") : (names.get(r.other ?? "") ?? "Collega"),
    lastAt: r.last_at, lastText: r.last_at ? preview(r.body ?? "", r.file_name) : null, unread: r.unread,
  }));
}

/** Unread messages in all conversations (for the menu badge and notifications). */
export async function chatUnread(d: SqlClient): Promise<{ total: number; latest: { threadId: string; sender: string; text: string; at: string } | null }> {
  const r = (await d.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM chat_messages x JOIN chat_members me ON me.thread_id = x.thread_id AND me.user_id = app_current_user_id()
      WHERE x.sender_id <> app_current_user_id() AND x.created_at > me.last_read_at`)).rows[0]!;
  const l = (await d.query<{ thread_id: string; sender: string; body: string; file_name: string | null; at: string }>(
    `SELECT x.thread_id, n.display_name AS sender, x.body, x.file_name, x.created_at::text AS at
       FROM chat_messages x JOIN chat_members me ON me.thread_id = x.thread_id AND me.user_id = app_current_user_id()
       JOIN app_chat_names() n ON n.user_id = x.sender_id
      WHERE x.sender_id <> app_current_user_id() AND x.created_at > me.last_read_at ORDER BY x.created_at DESC LIMIT 1`)).rows[0];
  return { total: r.total, latest: l ? { threadId: l.thread_id, sender: l.sender, text: preview(l.body, l.file_name), at: l.at } : null };
}

/** Messages of one conversation (null when the user is not a participant); marks them read. */
export async function chatMessages(d: SqlClient, threadId: string, limit = 300): Promise<{ title: string; messages: ChatMessage[] } | null> {
  const t = (await chatThreads(d)).find((x) => x.id === threadId);
  if (!t) return null;
  const names = new Map((await d.query<{ user_id: string; display_name: string }>("SELECT * FROM app_chat_names()")).rows.map((r) => [r.user_id, r.display_name]));
  const me = (await d.query<{ u: string }>("SELECT app_current_user_id() AS u")).rows[0]!.u;
  const rows = (await d.query<{ id: string; sender_id: string; body: string; created_at: string; file_name: string | null; file_mime: string | null; file_size: number | null }>(
    `SELECT * FROM (SELECT id, sender_id, body, created_at::text, file_name, file_mime, file_size FROM chat_messages
      WHERE thread_id = $1 ORDER BY created_at DESC LIMIT $2) s ORDER BY created_at`, [threadId, limit])).rows;
  return {
    title: t.title,
    messages: rows.map((r) => ({
      id: r.id, senderId: r.sender_id, sender: names.get(r.sender_id) ?? "Collega", mine: r.sender_id === me, body: r.body, createdAt: r.created_at,
      file: r.file_name ? { name: r.file_name, mime: r.file_mime!, size: r.file_size ?? 0 } : null,
    })),
  };
}

export async function markChatRead(d: SqlClient, threadId: string): Promise<void> {
  await d.query("UPDATE chat_members SET last_read_at = now() WHERE thread_id = $1 AND user_id = app_current_user_id()", [threadId]);
}

/** Sends a message (RLS: only into own conversations, as oneself, file only from the firm's folder). */
export async function sendChatMessage(d: SqlClient, threadId: string, body: string, file?: { key: string; name: string; mime: string; size: number } | null): Promise<string> {
  const text = body.trim().slice(0, 4000);
  if (!text && !file) throw new Error("messaggio vuoto");
  const r = await d.query<{ id: string }>(
    `INSERT INTO chat_messages (thread_id, organization_id, sender_id, body, file_key, file_name, file_mime, file_size)
     VALUES ($1, app_current_org_id(), app_current_user_id(), $2, $3, $4, $5, $6) RETURNING id`,
    [threadId, text, file?.key ?? null, file?.name.slice(0, 200) ?? null, file?.mime ?? null, file?.size ?? null]);
  await markChatRead(d, threadId);
  return r.rows[0]!.id;
}

/** The file attached to a message, if the user takes part in its conversation. */
export async function chatFile(d: SqlClient, messageId: string): Promise<ChatFile | null> {
  const r = (await d.query<{ file_key: string | null; file_name: string; file_mime: string }>(
    "SELECT file_key, file_name, file_mime FROM chat_messages WHERE id = $1", [messageId])).rows[0];
  return r?.file_key ? { key: r.file_key, name: r.file_name, mime: r.file_mime } : null;
}

/** The user's own generated reports, to share one in a conversation. */
export async function shareableReports(d: SqlClient, limit = 30): Promise<{ id: string; title: string; createdAt: string; key: string; size: number }[]> {
  return (await d.query<{ id: string; title: string; created_at: string; storage_key: string; byte_size: number }>(
    `SELECT id, title, created_at::text, storage_key, byte_size FROM generated_reports
      WHERE organization_id = app_current_org_id() AND created_by = app_current_user_id() ORDER BY created_at DESC LIMIT $1`, [limit])).rows
    .map((r) => ({ id: r.id, title: r.title, createdAt: r.created_at, key: r.storage_key, size: r.byte_size }));
}
