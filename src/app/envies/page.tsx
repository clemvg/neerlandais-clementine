"use client";
import { useState } from "react";
import { call, useCall } from "@/client/api";
import { Loading, Problem, StudentNav } from "@/components/ui";

const KINDS = [["theme", "Un thème", "Ex. : les concerts, le jardin, Bruges…"], ["mot", "Un mot", "Ex. : comment dit-on « grasse matinée » ?"], ["situation", "Une situation", "Ex. : téléphoner au plombier"]] as const;

export default function Wishes() {
  const { data, error, reload } = useCall("wishes", {});
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("theme");
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState("");
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  async function add(e: React.FormEvent) {
    e.preventDefault();
    try { await call("wishes.add", { category: kind, body }); setBody(""); setMsg("C'est noté !"); await reload(); } catch (x) { setMsg((x as Error).message); }
  }
  return (
    <>
      <main className="page">
        <h1>Mes envies</h1>
        <p className="lead">De quoi aimerais-tu parler ? Tes idées servent à choisir les prochains thèmes.</p>
        <form onSubmit={add} className="wish">
          <div className="seg3" role="radiogroup" aria-label="Type d'envie">{KINDS.map(([k, t]) => <button type="button" key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>{t}</button>)}</div>
          <input value={body} maxLength={300} required onChange={(e) => { setBody(e.target.value); setMsg(""); }} placeholder={KINDS.find((k) => k[0] === kind)![2]} aria-label="Ton envie" />
          <button className="btn wide" disabled={!body.trim()}>Ajouter</button>
          <p role="status">{msg}</p>
        </form>
        {data.length > 0 && <ul className="list">{data.map((w) => (
          <li key={w.id}><div><small>{KINDS.find((k) => k[0] === w.category)?.[1] ?? "Une idée"}{w.used && " · déjà en leçon"}</small><p>{w.body}</p></div>
            {!w.used && <button className="link" aria-label={`Supprimer ${w.body}`} onClick={async () => { await call("wishes.remove", { id: w.id }).catch((x) => setMsg(x.message)); await reload(); }}>Supprimer</button>}</li>
        ))}</ul>}
      </main>
      <StudentNav />
    </>
  );
}
