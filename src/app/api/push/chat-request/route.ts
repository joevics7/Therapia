import * as webpush from "web-push";
import { NextResponse } from "next/server";
import { adminClient } from "@/lib/admin";
import { bearer } from "@/lib/server";
import { userClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Tells a contact that someone wants to chat. Only the person who sent the request can trigger it, only for a
 * request that is still waiting and was made in the last two minutes, and only a few times an hour.
 */
export async function POST(req: Request) {
  const jwt = bearer(req);
  if (!jwt) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const me = await userClient(jwt).auth.getUser(jwt);
  if (me.error || !me.data.user || me.data.user.is_anonymous) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const uid = me.data.user.id;

  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  const db = adminClient();
  if (!pub || !priv || !db) return NextResponse.json({ status: "unavailable" });

  let chat = "";
  try { chat = String((await req.json()).chat ?? ""); } catch { /* below */ }
  if (!/^[0-9a-f-]{36}$/i.test(chat)) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  const limit = await db.rpc("rate_allow", { p_key: `chatreq:${uid}`, p_max: 10, p_window_secs: 3600 });
  if (limit.data === false) return NextResponse.json({ status: "limited" });

  const c = await db.from("stranger_chats").select("a,b,status,invited_by,started_at,expires_at").eq("id", chat).maybeSingle();
  const row = c.data as { a: string; b: string; status: string; invited_by: string | null; started_at: string; expires_at: string | null } | null;
  if (!row || row.status !== "invited" || row.invited_by !== uid || (row.a !== uid && row.b !== uid)) return NextResponse.json({ status: "ignored" });
  if (Date.now() - new Date(row.started_at).getTime() > 2 * 60 * 1000) return NextResponse.json({ status: "ignored" });
  const other = row.a === uid ? row.b : row.a;

  // never tell someone who has blocked or paused the sender
  const blocked = await db.from("stranger_blocks").select("user_id", { head: true, count: "exact" }).eq("user_id", other).eq("blocked", uid);
  const st = await db.from("stranger_status").select("paused,banned").eq("user_id", other).maybeSingle();
  if ((blocked.count ?? 0) > 0 || st.data?.paused || st.data?.banned) return NextResponse.json({ status: "ignored" });

  const prof = await db.from("profiles").select("username,display_name").eq("user_id", uid).maybeSingle();
  const name = (prof.data as { username?: string; display_name?: string } | null)?.username || (prof.data as { display_name?: string } | null)?.display_name || "A contact";

  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://www.theraping.app", pub, priv);
  const subs = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", other);
  const payload = JSON.stringify({ title: "Chat request", body: `${name} would like to chat.`, url: "/talk", tag: "chat-request" });
  let sent = 0;
  for (const s of (subs.data ?? []) as { id: string; endpoint: string; p256dh: string; auth: string }[]) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
    }
  }
  return NextResponse.json({ status: "ok", sent });
}
