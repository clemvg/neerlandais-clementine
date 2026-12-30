"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { call, useCall } from "@/client/api";
import { exerciseSummary, longDate, STATUS, TYPES } from "@/components/admin";
import { Field, Loading, Problem } from "@/components/ui";
import { CATALOG } from "@/lib/images";
import { LESSON_MAX, lessonSchema, zodMessage, type Exercise, type Lesson } from "@/lib/lesson";

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const BLANK: Record<Exercise["type"], () => Exercise> = {
  mcq: () => ({ id: "", type: "mcq", prompt: "", question: "", options: ["", "", ""], correct: [0], explanation: "", focus: "" }),
  order: () => ({ id: "", type: "order", prompt: "", tokens: [], answers: [], explanation: "", focus: "" }),
  cloze: () => ({ id: "", type: "cloze", prompt: "", text: "", hint: "", answers: [], explanation: "", focus: "" }),
  match: () => ({ id: "", type: "match", prompt: "Associe chaque image à son mot", pairs: ["tomaat", "wortel", "ei"].map((image) => ({ image, word: CATALOG[image]!.nl })), explanation: "", focus: "" }),
};

export default function Page() {
  const id = Number(useParams<{ id: string }>().id);
  const { data, error, reload } = useCall("admin.lesson", { id });
  const [draft, setDraft] = useState<Lesson | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  useEffect(() => { if (data) setDraft(structuredClone(data.content)); }, [data]);
  if (error) return <Problem error={error} retry={reload} />;
  if (!data || !draft) return <Loading />;
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.content);
  const act = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); try { await fn(); await reload(); setMsg(ok); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); } };
  const set = (p: Partial<Lesson>) => { setDraft({ ...draft, ...p }); setMsg(""); };
  const setEx = (i: number, e: Exercise) => set({ exercises: draft.exercises.map((x, k) => (k === i ? e : x)) });
  function save() {
    const r = lessonSchema.safeParse(draft);
    if (!r.success) { setMsg(zodMessage(r.error).replace(/exercises\.(\d+)/g, (_, n) => `exercice ${Number(n) + 1}`)); return; }
    void act(() => call("admin.save", { id, version: data!.version, content: r.data }), "Modifications enregistrées.");
  }
  return (
    <main className="page admin edit">
      <Link href="/admin" className="back">← Toutes les leçons</Link>
      <h1>{data.content.title}</h1>
      <p><span className={`badge ${data.status}`}>{STATUS[data.status]}</span> {longDate(data.date)}</p>
      {data.locked && <p className="alert">Cette séance est déjà partie : la leçon n'est plus modifiable.</p>}
      <div className="row">
        <Link className="btn soft" href={`/lecon?apercu=${id}`}>Voir comme elle</Link>
        {data.status === "draft" && !data.locked && <button className="btn" disabled={busy || dirty} onClick={() => act(() => call("admin.approve", { id, version: data.version }), "Leçon validée.")}>Valider</button>}
        {data.canUndo && !data.locked && <button className="btn soft" disabled={busy || dirty} onClick={() => act(() => call("admin.undo", { id }), "Version précédente rétablie, à valider.")}>Version précédente</button>}
      </div>
      {!data.locked && <form onSubmit={(e) => { e.preventDefault(); void act(() => call("admin.revise", { id, feedback }), "Demande envoyée. La leçon corrigée arrivera dans Telegram.").then(() => setFeedback("")); }}>
        <Field label="Demander une correction à l'IA"><textarea rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} minLength={3} maxLength={2000} required placeholder="Ex. : trop facile, ajoute deux phrases au passé" /></Field>
        <button className="btn soft" disabled={busy || dirty}>Envoyer</button></form>}

      <fieldset disabled={data.locked}>
        <h2>Contenu</h2>
        <Field label="Titre"><input value={draft.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label="Introduction"><textarea rows={3} value={draft.intro} onChange={(e) => set({ intro: e.target.value })} /></Field>
        <Lines key={data.version} label="Vocabulaire" hint="Un mot par ligne : néerlandais = français" value={draft.vocabulary.map((v) => `${v.nl} = ${v.fr}`)}
          onChange={(l) => set({ vocabulary: l.map((x) => { const [nl = "", ...fr] = x.split("="); return { nl: nl.trim(), fr: fr.join("=").trim() }; }) })} />
        {draft.exercises.map((e, i) => (
          <details key={`${data.version}-${i}-${e.id}`}>
            <summary><b>{i + 1}. {TYPES[e.type]}</b><span>{exerciseSummary(e)}</span></summary>
            <ExerciseForm e={e} onChange={(x) => setEx(i, x)} />
            <button type="button" className="link" onClick={() => set({ exercises: draft.exercises.filter((_, k) => k !== i) })}>Supprimer cet exercice</button>
          </details>
        ))}
        {draft.exercises.length < LESSON_MAX && <Field label="Ajouter un exercice"><select value="" onChange={(e) => set({ exercises: [...draft.exercises, BLANK[e.target.value as Exercise["type"]]()] })}>
          <option value="" disabled>Choisir un type</option>{Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>}
      </fieldset>
      <footer className="savebar"><p role="status">{msg}</p>{!data.locked && <button className="btn wide" disabled={!dirty || busy} onClick={save}>Enregistrer</button>}</footer>
    </main>
  );
}

/** Zone « une entrée par ligne » : le texte brut reste libre pendant la frappe. */
function Lines({ label, hint, value, onChange }: { label: string; hint?: string; value: string[]; onChange: (l: string[]) => void }) {
  const [t, setT] = useState(value.join("\n"));
  return <Field label={label} hint={hint}><textarea rows={Math.max(2, value.length)} value={t} onChange={(e) => { setT(e.target.value); onChange(lines(e.target.value)); }} /></Field>;
}

function ExerciseForm({ e, onChange }: { e: Exercise; onChange: (e: Exercise) => void }) {
  return (
    <>
      <Field label="Consigne"><input value={e.prompt} onChange={(x) => onChange({ ...e, prompt: x.target.value })} /></Field>
      {e.type === "mcq" && <>
        <Field label="Texte néerlandais (facultatif)"><input value={e.question} onChange={(x) => onChange({ ...e, question: x.target.value })} /></Field>
        <div className="field"><span>Options</span><small>Coche toutes les bonnes réponses.</small>
          {e.options.map((o, k) => <div className="opt" key={k}>
            <input type="checkbox" checked={e.correct.includes(k)} aria-label={`Option ${k + 1} correcte`} onChange={(x) => onChange({ ...e, correct: x.target.checked ? [...e.correct, k].sort() : e.correct.filter((c) => c !== k) })} />
            <input value={o} aria-label={`Option ${k + 1}`} onChange={(x) => onChange({ ...e, options: e.options.map((y, j) => (j === k ? x.target.value : y)) })} /></div>)}
          {e.options.length < 4 && <button type="button" className="link" onClick={() => onChange({ ...e, options: [...e.options, ""] })}>Ajouter une option</button>}
        </div></>}
      {e.type === "order" && <>
        <Lines label="Étiquettes" hint="Une par ligne" value={e.tokens} onChange={(tokens) => onChange({ ...e, tokens })} />
        <Lines label="Phrases acceptées" hint="Une par ligne" value={e.answers} onChange={(answers) => onChange({ ...e, answers })} /></>}
      {e.type === "cloze" && <>
        <Field label="Phrase" hint="Mets ___ à la place du mot"><input value={e.text} onChange={(x) => onChange({ ...e, text: x.target.value })} /></Field>
        <Field label="Indice"><input value={e.hint} onChange={(x) => onChange({ ...e, hint: x.target.value })} /></Field>
        <Lines label="Réponses acceptées" hint="Une par ligne" value={e.answers} onChange={(answers) => onChange({ ...e, answers })} /></>}
      {e.type === "match" && <div className="field"><span>Paires</span>{e.pairs.map((p, k) => <div className="opt" key={k}>
        <select value={p.image} aria-label={`Image ${k + 1}`} onChange={(x) => onChange({ ...e, pairs: e.pairs.map((y, j) => (j === k ? { image: x.target.value, word: CATALOG[x.target.value]?.nl ?? y.word } : y)) })}>
          {!CATALOG[p.image] && <option value={p.image}>Photo personnelle</option>}{Object.entries(CATALOG).map(([key, c]) => <option key={key} value={key}>{c.fr}</option>)}</select>
        <input value={p.word} aria-label={`Mot ${k + 1}`} onChange={(x) => onChange({ ...e, pairs: e.pairs.map((y, j) => (j === k ? { ...y, word: x.target.value } : y)) })} /></div>)}</div>}
      <Field label="Explication"><textarea rows={3} value={e.explanation} onChange={(x) => onChange({ ...e, explanation: x.target.value })} /></Field>
      <Field label="Point travaillé"><input value={e.focus} onChange={(x) => onChange({ ...e, focus: x.target.value })} /></Field>
    </>
  );
}
