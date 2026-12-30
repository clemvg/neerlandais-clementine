"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { ApiError } from "@/client/api";
import { Pit } from "./art";

export function Loading() { return <main className="center"><Pit mood="dodo" /><p>Un instant…</p></main>; }

export function Problem({ error, retry }: { error: ApiError; retry?: () => void }) {
  const auth = error.status === 401;
  return (
    <main className="center">
      <Pit mood="oups" size={120} />
      <h1>{auth ? "Rendez-vous dans Telegram" : "Petit pépin"}</h1>
      <p>{error.message}</p>
      {auth && typeof location !== "undefined" && location.hostname === "localhost" && <a className="btn" href="/simulateur">Ouvrir le simulateur</a>}
      {!auth && error.status !== 403 && retry && <button className="btn" onClick={retry}>Réessayer</button>}
    </main>
  );
}

const TABS = [["/", "Aujourd'hui"], ["/envies", "Mes envies"], ["/reglages", "Réglages"]] as const;
export function StudentNav() {
  const path = usePathname();
  return <nav className="tabs" aria-label="Navigation">{TABS.map(([h, t]) => <Link key={h} href={h} aria-current={path === h ? "page" : undefined}>{t}</Link>)}</nav>;
}
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{hint && <small>{hint}</small>}{children}</label>;
}
