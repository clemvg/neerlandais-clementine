import fs from "node:fs/promises";
import path from "node:path";

export interface Storage {
  put(key: string, bytes: Uint8Array, mime: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  /** Lien temporaire direct, ou null si l'app doit servir le fichier elle-même. */
  signedUrl(key: string, seconds: number): Promise<string | null>;
  remove(key: string): Promise<void>;
}

export class LocalStorage implements Storage {
  constructor(private dir: string) {}
  private file(key: string) {
    if (!/^[\w.-]+$/.test(key)) throw new Error("nom de fichier invalide");
    return path.join(this.dir, key);
  }
  async put(key: string, bytes: Uint8Array) {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(key), bytes);
  }
  async get(key: string) { return new Uint8Array(await fs.readFile(this.file(key))); }
  async signedUrl() { return null; }
  async remove(key: string) { await fs.rm(this.file(key), { force: true }); }
}

export class SupabaseStorage implements Storage {
  constructor(private url: string, private key: string, private fetchFn: typeof fetch = fetch, private bucket = "media") {}
  private async call(method: string, route: string, body?: BodyInit, mime?: string) {
    const res = await this.fetchFn(`${this.url.replace(/\/$/, "")}/storage/v1/${route}`, {
      method, body, signal: AbortSignal.timeout(60_000),
      headers: { apikey: this.key, Authorization: `Bearer ${this.key}`, ...(mime && { "Content-Type": mime }) },
    });
    if (!res.ok) throw new Error(`Supabase Storage ${method} : ${res.status}`);
    return res;
  }
  async put(key: string, bytes: Uint8Array, mime: string) {
    await this.call("POST", `object/${this.bucket}/${key}`, new Blob([bytes as BlobPart]), mime);
  }
  async get(key: string) {
    return new Uint8Array(await (await this.call("GET", `object/authenticated/${this.bucket}/${key}`)).arrayBuffer());
  }
  async signedUrl(key: string, seconds: number) {
    const r = await this.call("POST", `object/sign/${this.bucket}/${key}`, JSON.stringify({ expiresIn: seconds }), "application/json");
    const { signedURL } = (await r.json()) as { signedURL: string };
    return `${this.url.replace(/\/$/, "")}/storage/v1${signedURL}`;
  }
  async remove(key: string) { await this.call("DELETE", `object/${this.bucket}/${key}`); }
}
