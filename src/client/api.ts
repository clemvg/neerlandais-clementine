"use client";
import { useCallback, useEffect, useState } from "react";
import type { ActionName, Input, Output } from "@/lib/rpc";

type TelegramWebApp = { ready(): void; expand(): void; setHeaderColor?(c: string): void; setBackgroundColor?(c: string): void; HapticFeedback?: { notificationOccurred(t: string): void; selectionChanged(): void } };
const tg = () => (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;

/** initData arrive dans le fragment d'URL à l'ouverture ; on le garde pour les pages suivantes. */
export function initData(): string {
  const fromHash = new URLSearchParams(location.hash.slice(1));
  const data = fromHash.get("tgWebAppData");
  if (data) {
    sessionStorage.setItem("pit-auth", data);
    if (!fromHash.has("sim") && !document.getElementById("tg-sdk")) {
      const s = document.createElement("script");
      s.id = "tg-sdk"; s.src = "https://telegram.org/js/telegram-web-app.js";
      s.onload = () => { const w = tg(); w?.ready(); w?.expand(); w?.setHeaderColor?.("#eaf3e3"); w?.setBackgroundColor?.("#eaf3e3"); };
      document.head.append(s);
    }
    return data;
  }
  return sessionStorage.getItem("pit-auth") ?? "";
}

export const buzz = (ok: boolean) => { try { tg()?.HapticFeedback?.notificationOccurred(ok ? "success" : "error"); } catch { /* facultatif */ } };

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

export async function call<K extends ActionName>(action: K, input: Input<K>): Promise<Output<K>> {
  let res: Response;
  try {
    res = await fetch(`/api/rpc/${action}`, { method: "POST", headers: { Authorization: `tma ${initData()}`, "Content-Type": "application/json" }, body: JSON.stringify(input) });
  } catch { throw new ApiError(0, "Pas de connexion. Vérifie ton réseau."); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? "Quelque chose a coincé.");
  return body.data;
}

export function useCall<K extends ActionName>(action: K, input: Input<K>) {
  const key = JSON.stringify(input);
  const [state, set] = useState<{ data?: Output<K>; error?: ApiError }>({});
  const reload = useCallback(async () => {
    try { set({ data: await call(action, JSON.parse(key)) }); } catch (e) { set((s) => ({ ...s, error: e as ApiError })); }
  }, [action, key]);
  useEffect(() => { void reload(); }, [reload]);
  return { ...state, reload };
}
