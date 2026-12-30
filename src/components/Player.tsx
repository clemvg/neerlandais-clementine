"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { buzz } from "@/client/api";
import { CATALOG } from "@/lib/images";
import { grade, shuffled, type Grade } from "@/lib/grading";
import type { Answer, Exercise, Lesson } from "@/lib/lesson";
import { fr } from "@/lib/text";
import { Pit } from "./art";

export type PlayerLesson = {
  title: string; intro: string; vocabulary: Lesson["vocabulary"];
  items: { exercise: Exercise; warmup: boolean }[];
  answered: { idx: number; correct: boolean }[];
  media: Record<string, string>;
};
type Props = {
  lesson: PlayerLesson;
  preview?: boolean;
  /** Enregistre la réponse ; la promesse se résout avec la flamme quand la leçon est finie. */
  onAnswer: (idx: number, a: Answer) => void;
  onReport: (idx: number, comment: string) => Promise<unknown>;
  end: (score: { ok: number; total: number }) => React.ReactNode;
  onExit: () => void;
};

export function Player({ lesson, preview, onAnswer, onReport, end, onExit }: Props) {
  const total = lesson.items.length;
  const [results, setResults] = useState<Record<number, boolean>>(() => Object.fromEntries(lesson.answered.map((a) => [a.idx, a.correct])));
  const next = (from: number, r: Record<number, boolean>) => { for (let i = from; i < total; i++) if (!(i in r)) return i; return total; };
  const [pos, setPos] = useState(() => (lesson.answered.length ? next(0, Object.fromEntries(lesson.answered.map((a) => [a.idx, a.correct]))) : -1));
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [result, setResult] = useState<Grade | null>(null);
  const ok = Object.values(results).filter(Boolean).length;
  const item = lesson.items[pos];
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (document.activeElement?.tagName !== "INPUT") top.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, [pos]);

  function check() {
    if (!item || !answer || result) return;
    const g = grade(item.exercise, answer);
    setResult(g); setResults((r) => ({ ...r, [pos]: g.correct }));
    buzz(g.correct);
    onAnswer(pos, answer);
  }
  function go() { setResult(null); setAnswer(null); setPos(next(pos + 1, results)); }

  const bar = (
    <header className="play-top">
      <button className="x" onClick={onExit} aria-label="Quitter la leçon">✕</button>
      <div className="pips" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={Object.keys(results).length} aria-label="Progression">
        {lesson.items.map((_, i) => <i key={i} className={i in results ? (results[i] ? "ok" : "ko") : i === pos ? "cur" : ""} />)}
      </div>
    </header>
  );

  if (pos === -1) return (
    <main className="play">
      {bar}
      <section className="play-body intro">
        {preview && <p className="tag">Aperçu : rien n'est enregistré</p>}
        <h1 ref={top} tabIndex={-1}>{lesson.title}</h1>
        <div className="say"><Pit size={84} /><p>{fr(lesson.intro)}</p></div>
        <h2>Les mots du jour</h2>
        <dl className="vocab">{lesson.vocabulary.map((v) => <div key={v.nl}><dt lang="nl">{v.nl}</dt><dd>{fr(v.fr)}</dd></div>)}</dl>
      </section>
      <footer className="play-foot"><button className="btn wide" onClick={() => setPos(next(0, results))}>C'est parti</button></footer>
    </main>
  );
  if (!item) return <main className="play"><section className="play-body finish">{end({ ok, total })}</section></main>;

  const ex = item.exercise;
  return (
    <main className="play">
      {bar}
      <section className="play-body" key={pos}>
        {item.warmup && <p className="tag warm">On reprend une erreur</p>}
        <h1 className="ask" ref={top} tabIndex={-1}>{fr(ex.prompt)}</h1>
        <ExerciseView ex={ex} answer={answer} set={setAnswer} locked={Boolean(result)} result={result} media={lesson.media} submit={check} />
      </section>
      {result
        ? <Feedback ex={ex} result={result} onNext={go} last={next(pos + 1, results) === total} onReport={(c) => onReport(pos, c)} />
        : <footer className="play-foot"><button className="btn wide" disabled={!answer} onClick={check}>Vérifier</button></footer>}
    </main>
  );
}

function Feedback({ ex, result, onNext, last, onReport }: { ex: Exercise; result: Grade; onNext: () => void; last: boolean; onReport: (c: string) => Promise<unknown> }) {
  const [report, setReport] = useState<"no" | "form" | "sent" | "error">("no");
  const [comment, setComment] = useState("");
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { btn.current?.focus({ preventScroll: true }); }, []);
  const praise = useMemo(() => shuffled(["Super !", "Goed zo!", "Knap gedaan!", "Bien vu !"], ex.id + ex.prompt)[0], [ex]);
  return (
    <footer className={`verdict ${result.correct ? "ok" : "ko"}`}>
      <div aria-live="polite">
        <div className="verdict-head"><Pit mood={result.correct ? "bravo" : "oups"} size={58} /><h2>{result.correct ? praise : "Presque…"}</h2></div>
        {result.note && <p><strong>{fr(result.note)}</strong></p>}
        {!result.correct && ex.type !== "match" && <p className="sol">{result.expected.length > 1 ? "Réponses acceptées : " : "La bonne réponse : "}<b lang="nl">{result.expected.join(" ou ")}</b></p>}
        {result.correct && ex.type !== "match" && result.expected.length > 1 && <p className="sol">Aussi accepté : <span lang="nl">{result.expected.join(" ou ")}</span></p>}
        <p>{fr(ex.explanation)}</p>
      </div>
      {report === "form" && (
        <form className="report" onSubmit={async (e) => { e.preventDefault(); try { await onReport(comment); setReport("sent"); } catch { setReport("error"); } }}>
          <input autoFocus value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} placeholder="Qu'est-ce qui cloche ? (facultatif)" aria-label="Commentaire" />
          <button className="btn small">Envoyer</button>
        </form>
      )}
      {report === "sent" && <p>Merci, c'est signalé.</p>}
      {report === "error" && <p>Le signalement n'est pas parti. <button className="link" onClick={() => setReport("form")}>Réessayer</button></p>}
      <div className="verdict-act">
        {report === "no" && <button className="link" onClick={() => setReport("form")}>Signaler un problème</button>}
        <button ref={btn} className="btn" onClick={onNext}>{last ? "Terminer" : "Continuer"}</button>
      </div>
    </footer>
  );
}

type ViewProps = { ex: Exercise; answer: Answer | null; set: (a: Answer | null) => void; locked: boolean; result: Grade | null; media: Record<string, string>; submit: () => void };
function ExerciseView(p: ViewProps) {
  switch (p.ex.type) {
    case "mcq": return <Mcq {...p} ex={p.ex} />;
    case "order": return <Order {...p} ex={p.ex} />;
    case "cloze": return <Cloze {...p} ex={p.ex} />;
    case "match": return <Match {...p} ex={p.ex} />;
  }
}
type For<T extends Exercise["type"]> = ViewProps & { ex: Extract<Exercise, { type: T }> };

function Mcq({ ex, answer, set, locked }: For<"mcq">) {
  const options = useMemo(() => shuffled(ex.options.map((t, i) => ({ t, i })), ex.id + ex.prompt), [ex]);
  const choice = answer?.type === "mcq" ? answer.choice : -1;
  return (
    <>
      {ex.question && <p className="quote" lang="nl">{ex.question}</p>}
      <div className="options" role="radiogroup" aria-label="Réponses">
        {options.map((o) => (
          <button key={o.i} role="radio" aria-checked={choice === o.i} disabled={locked}
            className={`option ${locked && ex.correct.includes(o.i) ? "good" : locked && choice === o.i ? "bad" : ""}`}
            onClick={() => set({ type: "mcq", choice: o.i })}>{fr(o.t)}</button>
        ))}
      </div>
    </>
  );
}

function Order({ ex, set, locked, result }: For<"order">) {
  const chips = useMemo(() => shuffled(ex.tokens.map((t, i) => ({ t, i })), ex.id + ex.prompt), [ex]);
  const [picked, setPicked] = useState<number[]>([]);
  const update = (ids: number[]) => { setPicked(ids); set(ids.length ? { type: "order", tokens: ids.map((i) => ex.tokens[i]!) } : null); };
  return (
    <>
      <div className={`line ${result ? (result.correct ? "good" : "bad") : ""}`} lang="nl" aria-label="Ta phrase" role="group">
        {picked.map((i) => <button key={i} className="chip" disabled={locked} onClick={() => update(picked.filter((x) => x !== i))} aria-label={`Retirer ${ex.tokens[i]}`}>{ex.tokens[i]}</button>)}
        {!picked.length && <span className="ghost" lang="fr">Touche les mots dans l'ordre</span>}
      </div>
      <div className="chips" lang="nl" role="group" aria-label="Mots disponibles">
        {chips.map(({ t, i }) => <button key={i} className="chip" disabled={locked || picked.includes(i)} onClick={() => update([...picked, i])}>{t}</button>)}
      </div>
    </>
  );
}

function Cloze({ ex, answer, set, locked, result, submit }: For<"cloze">) {
  const [before, after] = ex.text.split("___");
  const value = answer?.type === "cloze" ? answer.text : "";
  const width = Math.max(5, ...ex.answers.map((a) => a.length)) + 2;
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <p className="cloze" lang="nl">{before}
        <input autoFocus value={value} disabled={locked} maxLength={80} style={{ width: `${width}ch` }} aria-label="Mot manquant"
          className={result ? (result.correct ? "good" : "bad") : ""} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
          onChange={(e) => set(e.target.value.trim() ? { type: "cloze", text: e.target.value } : null)} />{after}</p>
      {ex.hint && <p className="hint">Indice : {fr(ex.hint)}</p>}
    </form>
  );
}

function Match({ ex, set, locked, media }: For<"match">) {
  const words = useMemo(() => shuffled(ex.pairs.map((p) => p.word), ex.id + "mots"), [ex]);
  const [links, setLinks] = useState<Record<number, string>>({});
  const [img, setImg] = useState<number | null>(null);
  const [word, setWord] = useState<string | null>(null);
  function link(i: number, w: string) {
    const nextLinks = Object.fromEntries(Object.entries(links).filter(([k, v]) => Number(k) !== i && v !== w)) as Record<number, string>;
    nextLinks[i] = w;
    setLinks(nextLinks); setImg(null); setWord(null);
    set(Object.keys(nextLinks).length === ex.pairs.length ? { type: "match", words: ex.pairs.map((_, k) => nextLinks[k]!) } : null);
  }
  const used = Object.values(links);
  return (
    <>
      <div className="pics">
        {ex.pairs.map((p, i) => (
          <button key={i} disabled={locked} aria-pressed={img === i} className={`pic ${locked ? (links[i] === p.word ? "good" : "bad") : ""}`}
            onClick={() => (word ? link(i, word) : setImg(img === i ? null : i))}
            aria-label={`Image ${i + 1}${CATALOG[p.image] ? ` : ${CATALOG[p.image]!.fr}` : ""}${links[i] ? `, associée à ${links[i]}` : ""}`}>
            <img src={media[p.image] ?? `/images/${p.image}.webp`} alt="" width={112} height={112} />
            <span lang="nl" className={links[i] ? "put" : ""}>{links[i] ?? " "}</span>
            {locked && links[i] !== p.word && <span lang="nl" className="fix">{p.word}</span>}
          </button>
        ))}
      </div>
      {!locked && <div className="chips" lang="nl" role="group" aria-label="Mots à associer">
        {words.map((w) => <button key={w} className="chip" aria-pressed={word === w} disabled={used.includes(w)} onClick={() => (img !== null ? link(img, w) : setWord(word === w ? null : w))}>{w}</button>)}
      </div>}
    </>
  );
}
