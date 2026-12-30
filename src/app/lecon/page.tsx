"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { ApiError, call, useCall } from "@/client/api";
import { Pit } from "@/components/art";
import { Player } from "@/components/Player";
import { Loading, Problem } from "@/components/ui";
import type { Answer } from "@/lib/lesson";

export default function Page() { return <Suspense fallback={<Loading />}><Route /></Suspense>; }
function Route() {
  const id = Number(useSearchParams().get("apercu"));
  return id ? <Preview id={id} /> : <Today />;
}

function Preview({ id }: { id: number }) {
  const { data, error, reload } = useCall("admin.lesson", { id });
  const router = useRouter();
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const exit = () => router.push(`/admin/lecon/${id}`);
  return <Player preview lesson={{ ...data.content, items: data.content.exercises.map((exercise) => ({ exercise, warmup: false })), answered: [], media: data.media }}
    onAnswer={() => {}} onReport={async () => {}} onExit={exit}
    end={({ ok, total }) => <><Pit mood="bravo" size={140} /><h1>Fin de l'aperçu</h1><p>{ok} sur {total}. Rien n'a été enregistré.</p><button className="btn wide" onClick={exit}>Retour à la leçon</button></>} />;
}

function Today() {
  const { data, error, reload } = useCall("session", {});
  const router = useRouter();
  const queue = useRef<{ idx: number; answer: Answer }[]>([]);
  const busy = useRef(false);
  const [save, setSave] = useState<{ streak: number | null; failed: string | null }>({ streak: null, failed: null });
  if (error) return <Problem error={error} retry={reload} />;
  if (data === undefined) return <Loading />;
  if (data === null) return <main className="center"><Pit mood="dodo" size={120} /><h1>Pas encore l'heure</h1><p>Ta leçon arrive bientôt.</p><button className="btn" onClick={() => router.push("/")}>Retour</button></main>;

  /** Les réponses partent en arrière-plan, dans l'ordre ; en cas de coupure, elles attendent. */
  async function flush() {
    if (busy.current) return;
    busy.current = true;
    try {
      let tries = 0;
      while (queue.current[0]) {
        try {
          const r = await call("answer", { date: data!.date, ...queue.current[0] });
          queue.current.shift(); tries = 0;
          setSave({ streak: r.streak, failed: null });
        } catch (e) {
          if (++tries >= 3 || (e instanceof ApiError && e.status >= 400 && e.status < 500)) { setSave({ streak: null, failed: (e as Error).message }); break; }
          await new Promise((r) => setTimeout(r, 800 * tries));
        }
      }
    } finally { busy.current = false; }
  }
  return <Player lesson={data} onExit={() => router.push("/")}
    onAnswer={(idx, answer) => { queue.current.push({ idx, answer }); void flush(); }}
    onReport={(idx, comment) => call("report", { date: data.date, idx, comment })}
    end={({ ok, total }) => (
      <>
        <Pit mood={save.failed ? "oups" : "bravo"} size={150} />
        <h1>{ok === total ? "Sans faute !" : "Leçon terminée !"}</h1>
        <p className="score"><b>{ok}</b> bonne{ok > 1 ? "s" : ""} réponse{ok > 1 ? "s" : ""} sur {total}</p>
        {ok < total && <p>Tes erreurs reviendront demain, puis dans quelques jours. C'est là qu'on apprend le mieux.</p>}
        {save.failed
          ? <><p className="alert">Tes dernières réponses ne sont pas encore enregistrées. {save.failed}</p><button className="btn wide" onClick={flush}>Réessayer</button></>
          : save.streak !== null ? <p className="flame">🔥 {save.streak} jour{save.streak > 1 ? "s" : ""} de suite</p> : null}
        <button className={`btn wide ${save.failed ? "soft" : ""}`} onClick={() => router.push("/")}>Voir ma clémentine</button>
      </>
    )} />;
}
