"use client";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";

interface Unread { total: number; latest: { threadId: string; sender: string; text: string; at: string } | null }

/** Badge next to "Chat" and browser notifications for new messages, checked every 20 seconds while the app is open. */
export function ChatNotifier() {
  const [n, setN] = useState(0);
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const r = await fetch("/chat/unread", { cache: "no-store" }).catch(() => null);
      if (!r?.ok || stop) return;
      const u = (await r.json()) as Unread;
      setN(u.total);
      document.title = `${u.total ? `(${u.total}) ` : ""}Finance Desk`;
      const seen = localStorage.getItem("fd-chat-seen") ?? "";
      if (u.latest && u.latest.at > seen) {
        localStorage.setItem("fd-chat-seen", u.latest.at);
        if (path === "/chat") router.refresh();
        else if (seen && "Notification" in window && Notification.permission === "granted") {
          const note = new Notification(`Finance Desk · ${u.latest.sender}`, { body: u.latest.text, tag: u.latest.threadId });
          note.onclick = () => { window.focus(); router.push(`/chat?t=${u.latest!.threadId}`); };
        }
      }
    };
    void tick();
    const t = setInterval(tick, 20_000);
    return () => { stop = true; clearInterval(t); };
  }, [path, router]);
  return <a href="/chat" className={n ? "chatLink unread" : "chatLink"}>Chat{n ? <span className="badgeCount" aria-label={`${n} messaggi non letti`}>{n}</span> : null}</a>;
}

/** Asks the browser for permission to show notifications (only on the user's click). */
export function EnableNotifications() {
  const [state, setState] = useState<string>("unknown");
  useEffect(() => { setState("Notification" in window ? Notification.permission : "unsupported"); }, []);
  if (state === "granted") return <p className="fine">Notifiche attive su questo dispositivo.</p>;
  if (state === "unsupported") return <p className="fine">Questo browser non supporta le notifiche.</p>;
  if (state === "denied") return <p className="fine">Notifiche bloccate: riattivale dalle impostazioni del browser per questo sito.</p>;
  return <button className="ghost" type="button" onClick={async () => setState(await Notification.requestPermission())}>Attiva le notifiche</button>;
}
