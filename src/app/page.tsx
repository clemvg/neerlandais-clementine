"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useCall } from "@/client/api";
import { hour } from "@/lib/text";
import { Pit, Wheel } from "@/components/art";
import { Loading, Problem, StudentNav } from "@/components/ui";

export default function Home() {
  const me = useCall("me", {});
  const router = useRouter();
  const admin = me.data?.role === "admin";
  useEffect(() => { if (admin) router.replace("/admin"); }, [admin, router]);
  if (me.error) return <Problem error={me.error} retry={me.reload} />;
  if (!me.data || admin) return <Loading />;
  return <StudentHome />;
}

function StudentHome() {
  const { data, error, reload } = useCall("home", {});
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const { lesson: l, streak, doneToday } = data;
  const left = l ? l.count - l.answered : 0;
  return (
    <>
      <main className="page home">
        <h1>Dag {data.name} !</h1>
        <p className="lead">{streak > 0 ? `${streak} jour${streak > 1 ? "s" : ""} de suite${doneToday ? ", bravo !" : ". On continue ?"}` : "Un quartier par jour, et la clémentine se remplit."}</p>
        <Wheel days={data.week} streak={streak} />
        {!l ? (
          <section className="today"><Pit mood="dodo" size={72} /><div><h2>Ta leçon arrive à {hour(data.sendTime)}</h2><p>Encore un peu de patience.</p></div></section>
        ) : doneToday ? (
          <section className="today"><Pit mood="bravo" size={72} /><div><h2>C'est fait pour aujourd'hui</h2><p>La prochaine leçon arrive demain à {hour(data.sendTime)}.</p></div></section>
        ) : (
          <section className="today go">
            <div><p className="over">{l.review ? "Révision du jour" : "Leçon du jour"}</p><h2>{l.title}</h2><p>{l.answered ? `Encore ${left} exercice${left > 1 ? "s" : ""}` : `${l.count} exercices, 5 à 10 minutes`}</p></div>
            <Link className="btn wide" href="/lecon">{l.answered ? "Continuer" : "Commencer"}</Link>
          </section>
        )}
      </main>
      <StudentNav />
    </>
  );
}
