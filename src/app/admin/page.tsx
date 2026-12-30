"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { call, useCall } from "@/client/api";
import { SettingsForm } from "@/components/SettingsForm";
import { Loading, Problem } from "@/components/ui";
import { exerciseSummary, longDate, STATUS } from "@/components/admin";

const TABS = { semaine: "Leçons", idees: "Idées", mots: "Mots", progres: "Progrès", reglages: "Réglages" } as const;
type Tab = keyof typeof TABS;

export default function Page() { return <Suspense fallback={<Loading />}><Admin /></Suspense>; }
function Admin() {
  const wanted = useSearchParams().get("onglet") as Tab | null;
  const [tab, setTab] = useState<Tab>(wanted && wanted in TABS ? wanted : "semaine");
  const View = { semaine: Lessons, idees: Ideas, mots: Notes, progres: ProgressView, reglages: Settings }[tab];
  return (
    <main className="page admin">
      <nav className="admin-tabs" aria-label="Sections">{(Object.keys(TABS) as Tab[]).map((t) => <button key={t} aria-current={t === tab ? "page" : undefined} onClick={() => setTab(t)}>{TABS[t]}</button>)}</nav>
      <View />
    </main>
  );
}

/** Exécute une action puis recharge ; affiche l'erreur éventuelle. */
function useAct(reload: () => Promise<void>) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return { msg, busy, act: async (fn: () => Promise<unknown>, ok = "") => { setBusy(true); try { await fn(); setMsg(ok); await reload(); return true; } catch (e) { setMsg((e as Error).message); return false; } finally { setBusy(false); } } };
}

function Lessons() {
  const { data, error, reload } = useCall("admin.lessons", {});
  const { msg, busy, act } = useAct(reload);
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const drafts = data.lessons.filter((l) => l.status === "draft" && l.date > data.today).length;
  const row = (l: (typeof data.lessons)[number]) => (
    <li key={l.id}><Link href={`/admin/lecon/${l.id}`}><small>{longDate(l.date)}{l.theme && ` · ${l.theme}`}</small><p>{l.title}</p></Link>
      <span className={`badge ${l.locked ? "missed" : l.status}`}>{l.locked && l.status === "approved" ? "Envoyée" : STATUS[l.status]}</span></li>);
  const next = data.lessons.filter((l) => l.date >= data.today), past = data.lessons.filter((l) => l.date < data.today).reverse();
  return (
    <>
      <h1>Leçons</h1>
      {data.generating.map((t, i) => <p key={i} className="tag">« {t} » est en préparation</p>)}
      {drafts > 0 && <button className="btn wide" disabled={busy} onClick={() => act(() => call("admin.approveAll", { seenAt: data.seenAt }), "Leçons validées. Celles modifiées entre-temps restent à relire.")}>Tout valider ({drafts})</button>}
      <p role="status">{msg}</p>
      {next.length ? <ul className="list">{next.map(row)}</ul> : <p>Aucune leçon à venir. Envoie /themes au bot pour préparer la prochaine semaine.</p>}
      {past.length > 0 && <><h2>Passées</h2><ul className="list">{past.map(row)}</ul></>}
    </>
  );
}

function Ideas() {
  const { data, error, reload } = useCall("admin.ideas", {});
  const { msg, act } = useAct(reload);
  const [body, setBody] = useState("");
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <h1>Boîte à idées</h1>
      <p className="lead">Pour une photo ou une vidéo, envoie-la directement au bot avec sa légende.</p>
      <form className="row" onSubmit={async (e) => { e.preventDefault(); if (await act(() => call("admin.ideas.add", { body }))) setBody(""); }}>
        <input value={body} onChange={(e) => setBody(e.target.value)} required maxLength={1000} placeholder="Nouvelle idée" aria-label="Nouvelle idée" /><button className="btn">Ajouter</button></form>
      <p role="status">{msg}</p>
      {!data.length && <p>Rien pour l'instant.</p>}
      <ul className="list">{data.map((i) => (
        <li key={i.id}>
          {i.url && (i.mime?.startsWith("image/") ? <img className="thumb" src={i.url} alt={i.body || "Photo"} /> : <video className="thumb" src={i.url} controls preload="none" aria-label={i.body || "Vidéo"} />)}
          <div><small>{i.author === "student" ? "Envie de Clémentine" : "Ton idée"}{i.used && " · déjà utilisée"}</small><p>{i.body || <em>Sans légende</em>}</p>{i.description && <small>{i.description}</small>}</div>
          <button className="link" onClick={() => act(() => call("admin.ideas.remove", { id: i.id }))} aria-label={`Supprimer ${i.body}`}>Supprimer</button></li>
      ))}</ul>
    </>
  );
}

function Notes() {
  const { data, error, reload } = useCall("admin.notes", {});
  const { msg, act } = useAct(reload);
  const [nl, setNl] = useState(""), [fr, setFr] = useState(""), [remark, setRemark] = useState("");
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <h1>Mots à apprendre</h1>
      <form className="row" onSubmit={async (e) => { e.preventDefault(); if (await act(() => call("admin.word.add", { nl, fr }))) { setNl(""); setFr(""); } }}>
        <input value={nl} onChange={(e) => setNl(e.target.value)} required maxLength={80} placeholder="de fiets" aria-label="Néerlandais" lang="nl" />
        <input value={fr} onChange={(e) => setFr(e.target.value)} maxLength={120} placeholder="le vélo" aria-label="Français" /><button className="btn">Ajouter</button></form>
      <p role="status">{msg}</p>
      <ul className="list">{data.words.map((w) => <li key={w.id}><div><p><b lang="nl">{w.nl}</b> {w.fr}</p><small>{w.used ? "Déjà en leçon" : "Pour une prochaine leçon"}</small></div><button className="link" onClick={() => act(() => call("admin.word.remove", { id: w.id }))} aria-label={`Supprimer ${w.nl}`}>Supprimer</button></li>)}</ul>
      <h2>Remarques générales</h2>
      <p className="lead">L'IA les applique à toutes les prochaines leçons.</p>
      <form className="row" onSubmit={async (e) => { e.preventDefault(); if (await act(() => call("admin.remark.add", { body: remark }))) setRemark(""); }}>
        <input value={remark} onChange={(e) => setRemark(e.target.value)} required minLength={3} maxLength={500} placeholder="Ex. : plus de dialogues" aria-label="Remarque" /><button className="btn">Ajouter</button></form>
      <ul className="list">{data.remarks.map((r) => <li key={r.id}><p>{r.body}</p><button className="link" onClick={() => act(() => call("admin.remark.remove", { id: r.id }))} aria-label={`Supprimer ${r.body}`}>Supprimer</button></li>)}</ul>
    </>
  );
}

function ProgressView() {
  const { data: p, error, reload } = useCall("admin.progress", {});
  const { act } = useAct(reload);
  if (error) return <Problem error={error} retry={reload} />;
  if (!p) return <Loading />;
  return (
    <>
      <h1>Progrès</h1>
      <dl className="facts">
        <div><dt>Flamme</dt><dd>{p.streak} jour{p.streak > 1 ? "s" : ""}</dd></div>
        <div><dt>Leçons terminées</dt><dd>{p.lessonsDone} sur {p.lessonsSent}</dd></div>
        <div><dt>Bonnes réponses, 7 jours</dt><dd>{p.rate7 === null ? "–" : `${p.rate7} %`}</dd></div>
        <div><dt>Erreurs à revoir / acquises</dt><dd>{p.errors.active} / {p.errors.resolved}</dd></div>
      </dl>
      {p.days.length > 0 && <><h2>Deux dernières semaines</h2><table><thead><tr><th>Jour</th><th>Bonnes réponses</th><th>Terminée</th></tr></thead><tbody>
        {p.days.map((d) => <tr key={d.date}><td>{longDate(d.date)}</td><td>{d.n ? `${d.ok} sur ${d.n}` : "–"}</td><td>{d.done ? "Oui" : "Non"}</td></tr>)}</tbody></table></>}
      {p.reports.length > 0 && <><h2>Exercices signalés</h2><ul className="list">{p.reports.map((r) => <li key={r.id}><div><small>{longDate(r.date)}</small><p>{exerciseSummary(r.exercise)}</p>{r.comment && <p>« {r.comment} »</p>}</div><button className="link" onClick={() => act(() => call("admin.report.done", { id: r.id }))}>Traité</button></li>)}</ul></>}
      <h2>Erreurs fréquentes</h2>
      {p.frequent.length ? <ul className="list">{p.frequent.map((f) => <li key={f.focus}><p>{f.focus}</p><span>{f.wrong} sur {f.total}</span></li>)}</ul> : <p>Aucune erreur pour l'instant.</p>}
      {p.examples.length > 0 && <><h2>Exercices ratés</h2><ul className="list">{p.examples.map((e, i) => <li key={i}><p>{exerciseSummary(e.exercise)}</p><span className={`badge ${e.status === "resolved" ? "approved" : "draft"}`}>{e.status === "resolved" ? "Acquis" : `Raté ${e.wrong_count} fois`}</span></li>)}</ul></>}
    </>
  );
}

function Settings() {
  const { data, error, reload } = useCall("settings", {});
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  return <><h1>Réglages</h1><SettingsForm initial={data} keys={["sendTime", "reminderTime", "reviewTime", "themesTime"]} save={(p) => call("settings.admin", p)} /></>;
}
