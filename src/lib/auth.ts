import { createHmac, timingSafeEqual, createHash } from "node:crypto";
import type { Config } from "./config";

export type Role = "admin" | "student";
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();

export function safeEqual(a: string, b: string): boolean {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

export function roleOf(cfg: Config, userId: number): Role | null {
  return userId === cfg.adminId ? "admin" : userId === cfg.studentId ? "student" : null;
}

const checkString = (p: URLSearchParams) =>
  [...p.entries()].filter(([k]) => k !== "hash").map(([k, v]) => `${k}=${v}`).sort().join("\n");

/** Vérifie la signature initData de Telegram. Renvoie l'identifiant utilisateur, sinon null. */
export function verifyInitData(initData: string, botToken: string, now: Date, maxAgeSec = 24 * 3600): number | null {
  if (!initData || initData.length > 8000) return null;
  const p = new URLSearchParams(initData);
  if (new Set(p.keys()).size !== [...p.keys()].length) return null; // clés en double : suspect
  const hash = p.get("hash") ?? "";
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  const expected = hmac(hmac("WebAppData", botToken), checkString(p));
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;
  const age = now.getTime() / 1000 - Number(p.get("auth_date"));
  if (!(age >= -300 && age <= maxAgeSec)) return null;
  try {
    const id = JSON.parse(p.get("user") ?? "").id;
    return Number.isSafeInteger(id) ? id : null;
  } catch { return null; }
}

/** Fabrique un initData valide : simulateur et tests uniquement. */
export function signInitData(userId: number, botToken: string, now: Date): string {
  const p = new URLSearchParams({ user: JSON.stringify({ id: userId, first_name: "Simulation" }), auth_date: String(Math.floor(now.getTime() / 1000)) });
  p.set("hash", hmac(hmac("WebAppData", botToken), checkString(p)).toString("hex"));
  return p.toString();
}

/** Secret du webhook dérivé du jeton : une clé de moins à gérer. */
export const webhookSecret = (cfg: Pick<Config, "botToken">) => hmac(cfg.botToken, "pit-webhook").toString("hex");

const mediaSig = (cfg: Config, id: number, exp: number) => hmac(cfg.botToken, `pit-media:${id}:${exp}`).toString("hex");
/** Les balises <img> n'envoient pas d'en-tête : lien signé, valable 6 h. */
export function mediaUrl(cfg: Config, id: number, now: Date): string {
  const exp = Math.floor(now.getTime() / 1000) + 6 * 3600;
  return `/api/media/${id}?exp=${exp}&sig=${mediaSig(cfg, id, exp)}`;
}
export function checkMediaSig(cfg: Config, id: number, exp: number, sig: string, now: Date): boolean {
  return exp > now.getTime() / 1000 && safeEqual(sig, mediaSig(cfg, id, exp));
}
