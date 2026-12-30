"use client";
import { useState } from "react";
import type { Settings } from "@/services/settings";
import { hour } from "@/lib/text";
import { Field } from "./ui";

const LEVELS = [["A1", "A1, je débute"], ["A2", "A2, je me débrouille"], ["B1", "B1, je discute"], ["B2", "B2, je suis à l'aise"]] as const;
const range = (from: string, to: string) => {
  const out: string[] = [];
  for (let m = Number(from.slice(0, 2)) * 60 + Number(from.slice(3)); m <= Number(to.slice(0, 2)) * 60 + Number(to.slice(3)); m += 15)
    out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  return out;
};
const TIMES = {
  sendTime: ["Message du jour", "05:00", "17:00"], reminderTime: ["Rappel du soir", "18:00", "22:30"],
  reviewTime: ["Leçon du lendemain (pour toi)", "17:00", "22:30"], themesTime: ["Thèmes du dimanche (pour toi)", "07:00", "20:00"],
} as const;

export function SettingsForm({ initial, keys, save }: { initial: Settings; keys: (keyof typeof TIMES)[]; save: (p: Partial<Settings>) => Promise<unknown> }) {
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState("");
  async function change(patch: Partial<Settings>) {
    const before = v;
    setV({ ...v, ...patch });
    try { await save(patch); setMsg("Enregistré."); } catch (e) { setV(before); setMsg((e as Error).message); }
  }
  return (
    <form className="settings">
      <Field label="Niveau des leçons" hint="S'applique aux prochaines leçons générées.">
        <select value={v.level} onChange={(e) => change({ level: e.target.value as Settings["level"] })}>{LEVELS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      </Field>
      {keys.map((k) => { const [label, a, b] = TIMES[k]; const opts = range(a, b); return (
        <Field key={k} label={label}><select value={v[k]} onChange={(e) => change({ [k]: e.target.value })}>
          {(opts.includes(v[k]) ? opts : [v[k], ...opts]).map((t) => <option key={t} value={t}>{hour(t)}</option>)}</select></Field>); })}
      <p role="status">{msg}</p>
    </form>
  );
}
