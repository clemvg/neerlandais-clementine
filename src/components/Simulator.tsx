"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SimMessage } from "@/adapters/telegram";

type Who = "admin" | "student";
type State = { now: { date: string; time: string }; messages: SimMessage[]; toasts: string[]; adminId: number; studentId: number; appUrl: string; auth: Record<Who, string> };

export function Simulator() {
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [app, setApp] = useState<{ who: Who; url: string } | null>(null);
  const send = useCallback(async (body: object) => {
    setBusy(true);
    try { const r = await fetch("/api/sim", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); if (r.ok) setS(await r.json()); } finally { setBusy(false); }
  }, []);
  useEffect(() => { void send({ op: "state" }); }, [send]);
  if (!s) return <p className="sim-load">Démarrage de la simulation…</p>;
  const jumps: [string, number, string][] = [["Ce soir, 19 h", 0, "19:00"], ["Ce soir, 20 h", 0, "20:00"], ["Demain, 8 h", 1, "08:00"], ["Dimanche, 10 h", (7 - (new Date(`${s.now.date}T12:00:00Z`).getUTCDay() || 7)), "10:00"]];
  const open = (who: Who) => (url: string) => setApp({ who, url: `${url.replace(s.appUrl, "") || "/"}#sim=1&tgWebAppData=${encodeURIComponent(s.auth[who])}` });
  return (
    <main className="sim">
      <header><h1>Simulateur Telegram</h1><p>Il est {s.now.time.replace(":", " h ")}, le {s.now.date}. Aucun vrai message n'est envoyé.</p>
        <div className="row">{jumps.map(([t, days, time]) => <button key={t} className="btn small soft" disabled={busy || (days === 0 && time <= s.now.time)} onClick={() => send({ op: "goto", days, time })}>{t}</button>)}</div></header>
      <div className="sim-cols">
        <Chat title="Toi (admin)" who="admin" id={s.adminId} s={s} send={send} busy={busy} open={open("admin")} />
        <Chat title="Clémentine" who="student" id={s.studentId} s={s} send={send} busy={busy} open={open("student")} />
        <section className="sim-app"><h2>Mini App{app && (app.who === "admin" ? " (admin)" : " (Clémentine)")}</h2>
          {app ? <iframe key={app.url} src={app.url} title="Mini App" /> : <p>Appuie sur un bouton qui ouvre l'app.</p>}</section>
      </div>
    </main>
  );
}

function Chat({ title, who, id, s, send, busy, open }: { title: string; who: Who; id: number; s: State; send: (b: object) => Promise<void>; busy: boolean; open: (url: string) => void }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const list = s.messages.filter((m) => m.chatId === id);
  useEffect(() => { end.current?.scrollTo(0, end.current.scrollHeight); }, [list.length]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (file) {
      const url = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsDataURL(file); });
      await send({ op: "file", who, mime: file.type, base64: url.split(",")[1], caption: text });
    } else if (text.trim()) await send({ op: "text", who, text });
    setText(""); setFile(null);
  }
  return (
    <section className="chat" data-who={who}>
      <h2>{title}</h2>
      <div className="chat-log" ref={end}>
        {!list.length && <p className="ghost">Écris « /start » ou « /aide ».</p>}
        {list.map((m) => <div key={m.id} className={`bubble ${m.from}`}>
          {/* Texte du bot : HTML déjà échappé côté serveur. Texte tapé : jamais interprété. */}
          {m.from === "bot" ? <p dangerouslySetInnerHTML={{ __html: m.text }} /> : <p>{m.text}</p>}
          {m.keyboard?.map((r, i) => <div key={i} className="kb">{r.map((b) => <button key={b.text} disabled={busy} onClick={() => (b.webApp ? open(b.webApp) : send({ op: "press", who, data: b.data }))}>{b.text}</button>)}</div>)}
        </div>)}
      </div>
      <form onSubmit={submit}><input value={text} onChange={(e) => setText(e.target.value)} placeholder={file ? "Légende" : "Message"} aria-label={`Message de ${title}`} />
        <label className="clip">📎<input type="file" accept="image/*,video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Joindre un fichier" /></label><button className="btn small" disabled={busy}>Envoyer</button></form>
      {file && <small>{file.name}</small>}
    </section>
  );
}
