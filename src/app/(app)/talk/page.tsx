"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HelpSheet, PageHead, Sheet, useToast } from "@/components/ui";
import { authPost } from "@/lib/api";
import { enablePush, pushActive, pushState } from "@/lib/push";
import { needLabel } from "@/lib/needs";
import { supabase } from "@/lib/supabase";

type Contact = { id: string; name: string; last: string; invited: string | null; waiting: string | null };
type Pending = { id: string; last: string; shared: string[] };
type Me = { agreed: boolean; blocked: boolean; active: string | null; contacts: Contact[]; pending: Pending[] };
type Chat = { id: string; status: "invited" | "active" | "ended"; shared: string[]; ended_by_me: boolean | null; my_keep: boolean; their_keep: boolean; contact: boolean; name: string | null; invited_by_me: boolean; rated: boolean; reported: boolean; expires: string | null };
type Msg = { id: number; mine: boolean; body: string; created_at: string };

// Quick friendly check; the database applies the same kind of rule and has the final say.
const PERSONAL = /(https?:\/\/|www\.|\.(com|ng|net|org|co|io|me)\b|@[a-z0-9_]{2,}|\w@\w|whatsapp|telegram|instagram|snapchat|tiktok|facebook|\+?\d[\s\-.]?(\d[\s\-.]?){8,})/i;
const PERSONAL_MSG = "Please don't share links, phone numbers, social handles or other personal details.";
const REASONS: [string, string][] = [
  ["harassment", "Rude or abusive"], ["sexual", "Sexual messages"], ["scam", "Asking for money or a scam"],
  ["personal", "Asked for personal details"], ["underage", "Seems under 18"], ["other", "Something else"],
];

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const sharedText = (s: string[]) => (s.length ? `You both picked: ${s.map(needLabel).join(", ")}` : "Someone who is also here to talk");

export default function Talk() {
  const [view, setView] = useState<"loading" | "intro" | "searching" | "chat">("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [waited, setWaited] = useState(0);
  const [gaveUp, setGaveUp] = useState(false);
  const [open, setOpen] = useState<Contact | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<Contact | null>(null);
  const [busy, setBusy] = useState(false);
  const [canNotify, setCanNotify] = useState(false);
  const { say, toast } = useToast();

  useEffect(() => { pushActive().then((on) => setCanNotify(!on && pushState() === "ready")); }, []);

  const loadMe = useCallback(async () => {
    const { data, error } = await supabase().rpc("stranger_me");
    if (error || !data) { say("Couldn't load this. Check your connection and try again."); setView("intro"); return; }
    const m = data as Me;
    setMe(m);
    if (m.active) { setChatId(m.active); setView("chat"); } else setView("intro");
  }, [say]);

  useEffect(() => { loadMe(); }, [loadMe]);

  // While you are on this screen, quietly check for new chat requests from your contacts.
  useEffect(() => {
    if (view !== "intro") return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      const { data } = await supabase().rpc("stranger_me");
      if (data) setMe(data as Me);
    }, 6000);
    return () => clearInterval(t);
  }, [view]);

  async function chatWith(c: Contact) {
    if (busy) return;
    setBusy(true);
    const { data, error } = c.invited
      ? await supabase().rpc("stranger_accept", { p_chat: c.invited }).then((r) => ({ data: c.invited, error: r.error }))
      : await supabase().rpc("stranger_contact_chat", { p_contact: c.id });
    setBusy(false);
    if (error || !data) {
      say(error?.message.includes("unavailable") ? "You can't chat with this contact right now." : error?.message.includes("rate") ? "Too many requests. Try again later." : "Couldn't start the chat. Try again.");
      loadMe(); return;
    }
    setOpen(null);
    if (!c.invited) authPost("/api/push/chat-request", { chat: data }).catch(() => {}); // lets them know, if they turned notifications on
    setChatId(data as string); setView("chat");
  }
  async function removeContact(c: Contact) {
    setConfirmRemove(null); setOpen(null);
    const { error } = await supabase().rpc("stranger_contact_remove", { p_contact: c.id });
    say(error ? "Couldn't remove the contact. Try again." : "Contact removed.");
    loadMe();
  }

  // Searching: ask again every two seconds. Shared topics are tried first; after about 30 seconds anyone will do.
  useEffect(() => {
    if (view !== "searching") return;
    let stop = false; const started = Date.now();
    const tick = async () => {
      if (stop) return;
      const { data, error } = await supabase().rpc("stranger_find");
      if (stop) return;
      if (error) {
        stop = true;
        if (error.message.includes("paused")) say("This feature is paused for your account while we review a report.");
        else if (error.message.includes("rate")) say("Too many tries. Please wait a few minutes.");
        else say("Couldn't search right now. Try again.");
        setView("intro"); loadMe(); return;
      }
      const d = data as { chat: string | null };
      if (d.chat) { stop = true; setChatId(d.chat); setView("chat"); return; }
      const secs = Math.round((Date.now() - started) / 1000);
      setWaited(secs);
      if (secs >= 180) { stop = true; supabase().rpc("stranger_leave"); setGaveUp(true); setView("intro"); return; }
    };
    tick();
    const t = setInterval(tick, 2000);
    return () => { stop = true; clearInterval(t); };
  }, [view, say, loadMe]);

  async function start() {
    setGaveUp(false); setWaited(0);
    if (!me?.agreed) {
      const { error } = await supabase().rpc("stranger_agree");
      if (error) { say("Couldn't save that. Try again."); return; }
    }
    setView("searching");
  }
  async function cancel() { await supabase().rpc("stranger_leave"); setView("intro"); loadMe(); }

  if (view === "loading") return <p className="muted">Loading…</p>;

  if (view === "searching") {
    return (
      <div className="pg-narrow stack">
        {toast}
        <PageHead title="Looking for someone…" sub="We try to match you with someone who picked similar topics." />
        <div className="card stack" style={{ textAlign: "center" }} role="status">
          <span style={{ fontSize: 44 }} aria-hidden="true">💬</span>
          <b>{waited < 30 ? "Looking for a good match…" : "Widening the search to anyone online…"}</b>
          <span className="fine">{waited}s. You can leave this screen open. Remember, don&rsquo;t share personal details.</span>
        </div>
        <button className="btn ghost big" onClick={cancel}>Cancel</button>
      </div>
    );
  }

  if (view === "chat" && chatId) {
    return <ChatView id={chatId} onLeave={() => { setChatId(null); loadMe(); }} onAgain={() => { setChatId(null); start(); }} />;
  }

  return (
    <div className="pg-narrow stack">
      {toast}
      <PageHead title="Talk to someone" sub="A private text chat with another person on Therapia." />
      {me?.blocked && <div className="card" role="alert"><b>This feature is paused for your account.</b><p className="muted">A report is being reviewed. Groups and tools still work as normal.</p></div>}
      {me && me.contacts.some((c) => c.invited) && (
        <div className="card" role="status"><b>{me.contacts.filter((c) => c.invited).map((c) => c.name).join(", ")} would like to chat.</b><p className="muted">Tap their name below to accept.</p></div>
      )}
      {gaveUp && <div className="card" role="status"><b>No one is online right now.</b><p className="muted">Try again in a little while, or visit a group.</p></div>}
      {me && (me.contacts.length > 0 || me.pending.length > 0) && (
      <div className="stack">
        <div className="eyebrow">Your contacts</div>
        {canNotify && (
          <div className="card row" style={{ gap: 12, alignItems: "center" }}>
            <span className="fine" style={{ flex: 1 }}>Get a notification when a contact wants to chat.</span>
            <button className="btn soft sm" onClick={async () => { const ok = await enablePush(); say(ok ? "Notifications are on." : "Couldn't turn on notifications."); if (ok) setCanNotify(false); }}>Turn on</button>
          </div>
        )}
        {me?.pending.map((c) => (
          <button key={c.id} className="card row adm-line" style={{ textAlign: "left", gap: 12, cursor: "pointer" }} onClick={() => { setChatId(c.id); setView("chat"); }}>
            <span style={{ fontSize: 26 }} aria-hidden="true">🤝</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b>Someone wants to keep in touch</b><br />
              <span className="fine">{c.shared.length ? c.shared.map(needLabel).join(", ") + " · " : ""}{ago(c.last)}</span>
            </span>
            <span className="btn soft sm">Open</span>
          </button>
        ))}
        {me?.contacts.map((c) => (
          <button key={c.id} className="card row adm-line" style={{ textAlign: "left", gap: 12, cursor: "pointer" }} onClick={() => setOpen(c)} aria-label={`Contact ${c.name}`}>
            <span className="av" style={{ "--s": "40px", background: "var(--sun)" } as React.CSSProperties} aria-hidden="true">{c.name.slice(0, 1).toUpperCase()}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b>{c.name}</b><br />
              <span className="fine">{c.invited ? "Wants to chat with you" : c.waiting ? "Request sent. Waiting for them" : `Last chat ${ago(c.last)}`}</span>
            </span>
            <span className="btn soft sm">{c.invited ? "Accept" : "Open"}</span>
          </button>
        ))}
      </div>

      )}

      <div className="card stack">
        <b className="display" style={{ fontSize: 20 }}>Before you start</b>
        <ul className="stack" style={{ margin: 0, paddingLeft: 20, gap: 6 }}>
          <li><b>Stay anonymous.</b> Don&rsquo;t share your real name, phone number, address, workplace, social media or bank details. We block links and phone numbers.</li>
          <li><b>Be kind.</b> No insults, pressure or sexual talk. Anyone can end the chat at any time.</li>
          <li><b>This is peer support.</b> The person is not a therapist. In an emergency call 112 or tap &ldquo;Need help now&rdquo;.</li>
          <li><b>Privacy.</b> Chat messages are always deleted 24 hours after a chat ends. Reported chats are kept 30 days for review. If you both choose Keep in touch, you each appear in the other&rsquo;s Contacts by username. Only do that with someone you trust. You can remove a contact at any time.</li>
        </ul>
        {!me?.agreed && (
          <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />I am 18 or older and I agree to these rules.</label>
        )}
        <button className="btn primary big" disabled={me?.blocked || (!me?.agreed && !agree)} onClick={start}>Find someone to talk to</button>
      </div>

      {me && me.contacts.length === 0 && me.pending.length === 0 && (
        <p className="muted">After a chat, you can both choose Keep in touch. Your contacts then appear here by username, and you can start a new chat with them any time.</p>
      )}
      {open && (
        <Sheet onClose={() => setOpen(null)}>
          <h3 className="display">{open.name}</h3>
          <p className="muted">{open.invited ? `${open.name} would like to chat.` : "They get a request to chat. The chat starts when they accept. Messages are deleted 24 hours after you end it."}</p>
          <button className="btn primary" disabled={busy} onClick={() => chatWith(open)}>{open.invited ? "Accept and chat" : open.waiting ? "Open the request" : `Chat with ${open.name}`}</button>
          <button className="btn ghost" onClick={() => setConfirmRemove(open)}>Remove contact</button>
          <button className="btn ghost" onClick={() => setOpen(null)}>Close</button>
        </Sheet>
      )}
      {confirmRemove && (
        <Sheet center onClose={() => setConfirmRemove(null)}>
          <h3 className="display">Remove {confirmRemove.name}?</h3>
          <p>They are removed from your contacts and you are removed from theirs. You won&rsquo;t be matched with each other again.</p>
          <button className="btn primary" onClick={() => removeContact(confirmRemove)}>Yes, remove</button>
          <button className="btn ghost" onClick={() => setConfirmRemove(null)}>Keep contact</button>
        </Sheet>
      )}
    </div>
  );
}

function ChatView({ id, onLeave, onAgain }: { id: string; onLeave: () => void; onAgain: () => void }) {
  const [chat, setChat] = useState<Chat | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [help, setHelp] = useState(false);
  const [report, setReport] = useState(false);
  const [reason, setReason] = useState("harassment");
  const [note, setNote] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const prevStatus = useRef<string | null>(null);
  const prevContact = useRef(false);
  const leaveRef = useRef(onLeave);
  leaveRef.current = onLeave;
  const { say, toast } = useToast();

  const poll = useCallback(async () => {
    const [c, m] = await Promise.all([supabase().rpc("stranger_chat", { p_chat: id }), supabase().rpc("stranger_messages", { p_chat: id })]);
    if (c.error) return;
    if (!c.data) { leaveRef.current(); return; } // the chat has been deleted
    const next = c.data as Chat;
    if (prevStatus.current === "ended" && next.contact && !prevContact.current) say(`You're now in each other's contacts${next.name ? ": " + next.name : ""}.`);
    if (prevStatus.current === "invited" && next.status === "active") say("They accepted. You're connected.");
    prevContact.current = next.contact;
    prevStatus.current = next.status;
    setChat(next);
    if (Array.isArray(m.data)) setMsgs(m.data as Msg[]);
  }, [id, say]);

  useEffect(() => {
    poll();
    const t = setInterval(() => { if (!document.hidden) poll(); }, 2000);
    return () => clearInterval(t);
  }, [poll]);

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs.length, chat?.status]);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    if (PERSONAL.test(body)) { say(PERSONAL_MSG); return; }
    setSending(true);
    const { error } = await supabase().rpc("stranger_send", { p_chat: id, p_body: body });
    setSending(false);
    if (error) {
      const m = error.message;
      say(m.includes("personal") ? PERSONAL_MSG : m.includes("ended") ? "This chat has ended." : m.includes("rate") ? "Slow down a little." : "Message didn't send. Try again.");
      poll(); return;
    }
    setText(""); poll();
  }

  async function endChat() {
    const { error } = await supabase().rpc("stranger_end", { p_chat: id });
    if (error) say("Couldn't end the chat. Try again."); else poll();
  }
  async function rate(n: number) {
    const { error } = await supabase().rpc("stranger_rate", { p_chat: id, p_score: n });
    say(error ? "Couldn't save that." : "Thanks. This helps us match people well.");
    poll();
  }
  async function keep(v: boolean) {
    const { data, error } = await supabase().rpc("stranger_keep", { p_chat: id, p_keep: v });
    if (error) { say("Couldn't save that. Try again."); return; }
    if (data) setChat(data as Chat);
    poll();
  }
  async function sendReport() {
    const { error } = await supabase().rpc("stranger_report", { p_chat: id, p_reason: reason, p_note: note });
    setReport(false);
    say(error ? "Couldn't send the report. Try again." : "Reported. We'll review it, and you won't be matched with them again.");
    poll();
  }

  if (!chat) return <p className="muted">Loading…</p>;

  // ---- the chat has ended ----
  if (chat.status === "ended") {
    return (
      <div className="pg-narrow stack">
        {toast}
        <h1 className="display ptitle">Chat ended</h1>
        <p className="muted">{chat.ended_by_me ? "You ended the chat." : "The other person ended the chat."} Thank you for showing up for someone.</p>

        <div className="card stack">
          <b>How was it?</b>
          <span className="fine">Only our team sees ratings. They help us match people well.</span>
          {chat.rated ? <span role="status">Thanks for rating.</span> : (
            <span className="row" style={{ gap: 6 }} role="group" aria-label="Rate this chat from 1 to 5">
              {[1, 2, 3, 4, 5].map((n) => <button key={n} className="btn soft" style={{ minWidth: 48 }} onClick={() => rate(n)} aria-label={`${n} out of 5`}>{n} ★</button>)}
            </span>
          )}
        </div>

        {chat.contact && <div className="card" role="status"><b>{chat.name} is in your contacts.</b><p className="muted">You can chat again from Your contacts. The messages from this chat are deleted in 24 hours.</p></div>}
        {!chat.reported && !chat.contact && (
          <div className="card stack">
            <b>Keep in touch?</b>
            <span className="muted">If you both choose this, you&rsquo;ll each appear in the other&rsquo;s Contacts by username, so you can chat again later. The messages from this chat are still deleted. Only choose this if you&rsquo;re comfortable sharing your username. Either of you can remove the contact at any time.</span>
            {chat.their_keep && !chat.my_keep && <b role="status">They&rsquo;d like to keep in touch.</b>}
            {chat.my_keep
              ? <><span role="status">You asked to keep in touch. We&rsquo;ll tell you if they agree.</span><button className="btn ghost" onClick={() => keep(false)}>Undo</button></>
              : <button className="btn primary big" onClick={() => keep(true)}>Keep in touch</button>}
          </div>
        )}

        <div className="stack">
          <button className="btn accent big" onClick={onAgain}>Find someone new</button>
          <button className="btn ghost big" onClick={onLeave}>Back</button>
          {!chat.reported && <button className="btn ghost sm" onClick={() => setReport(true)}>⚑ Report this person</button>}
          {chat.reported && <span className="fine" role="status">You reported this chat. Thank you.</span>}
        </div>
        {report && <ReportSheet reason={reason} setReason={setReason} note={note} setNote={setNote} onClose={() => setReport(false)} onSend={sendReport} />}
      </div>
    );
  }

  // ---- a request to chat that is still waiting ----
  if (chat.status === "invited") {
    return (
      <div className="pg-narrow stack">
        {toast}
        <PageHead title={chat.name ? `Waiting for ${chat.name}` : "Waiting"} sub="Your chat request was sent." />
        <div className="card stack" style={{ textAlign: "center" }} role="status">
          <span style={{ fontSize: 44 }} aria-hidden="true">⏳</span>
          <b>The chat starts when they accept.</b>
          <span className="fine">This screen updates by itself. You can leave and come back. The request expires after 24 hours.</span>
        </div>
        <button className="btn ghost big" onClick={async () => { await endChat(); onLeave(); }}>Cancel request</button>
      </div>
    );
  }

  // ---- an active chat ----
  const them = chat.contact && chat.name ? chat.name : "Stranger";
  return (
    <div className="pg-narrow stack">
      {toast}
      <header className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div>
          <h1 className="display ptitle">{them}</h1>
          <p className="muted">{chat.contact ? "From your contacts. Messages are deleted 24 hours after the chat ends." : sharedText(chat.shared)}</p>
        </div>
        <button className="pill-help" onClick={() => setHelp(true)}>♥ Need help now</button>
      </header>
      <button className="btn big" style={{ background: "#d6453d", color: "#fff", minHeight: 56, fontSize: 18, fontWeight: 800 }} onClick={endChat}>
        End chat
      </button>
      <p className="fine" style={{ margin: 0 }}>Don&rsquo;t share your name, number, address or social media. Be kind. You can end the chat at any time.</p>

      <div className="chat">
        <div className="panel tall" role="log" aria-live="polite">
          {msgs.length === 0 && <p className="empty">You&rsquo;re connected. Say hello. You don&rsquo;t have to explain everything.</p>}
          {msgs.map((m) => (
            <div className={`msg${m.mine ? " me" : ""}`} key={m.id}>
              <span className="av" style={{ "--s": "30px", background: m.mine ? "var(--sun)" : "var(--muted)" } as React.CSSProperties} aria-hidden="true">{m.mine ? "Y" : "?"}</span>
              <div className="bub">
                <div className="who">{m.mine ? "You" : them}</div>
                <p>{m.body}</p>
              </div>
            </div>
          ))}
          <div ref={end} />
        </div>
        <form className="chatform" onSubmit={send}>
          <textarea className="field" rows={2} value={text} maxLength={1000} placeholder="Write something kind…" aria-label="Message"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }} />
          <button className="btn primary" type="submit" disabled={sending || !text.trim()} aria-label="Send">Send</button>
        </form>
      </div>
      <button className="btn ghost sm" onClick={() => setReport(true)}>⚑ Report this person</button>

      {help && <HelpSheet onClose={() => setHelp(false)} />}
      {report && <ReportSheet reason={reason} setReason={setReason} note={note} setNote={setNote} onClose={() => setReport(false)} onSend={sendReport} />}
    </div>
  );
}

function ReportSheet({ reason, setReason, note, setNote, onClose, onSend }: { reason: string; setReason: (v: string) => void; note: string; setNote: (v: string) => void; onClose: () => void; onSend: () => void }) {
  return (
    <Sheet onClose={onClose}>
      <h3 className="display">Report this person</h3>
      <p>This ends the chat, keeps it for our team to review, and you won&rsquo;t be matched with them again.</p>
      <div className="stack" role="radiogroup" aria-label="Reason">
        {REASONS.map(([v, l]) => (
          <label className="check" key={v}><input type="radio" name="reason" checked={reason === v} onChange={() => setReason(v)} />{l}</label>
        ))}
      </div>
      <textarea className="field" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything else we should know? (optional)" aria-label="Details" />
      <button className="btn primary" onClick={onSend}>Send report</button>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
    </Sheet>
  );
}
