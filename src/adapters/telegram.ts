export type Button = { text: string; data?: string; webApp?: string };
export type Keyboard = Button[][];

export interface Telegram {
  send(chatId: number, html: string, keyboard?: Keyboard): Promise<number>;
  answerCallback(id: string, text?: string): Promise<void>;
  download(fileId: string): Promise<Uint8Array>;
}

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const MAX_FILE = 20 * 1024 * 1024; // limite de téléchargement des bots Telegram

export class RealTelegram implements Telegram {
  constructor(private token: string, private fetchFn: typeof fetch = fetch) {}

  private async call<T>(method: string, body: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchFn(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new Error(`Telegram ${method} : réseau indisponible`); // ne jamais journaliser l'URL : elle contient le jeton
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
    if (!data.ok) throw new Error(`Telegram ${method} : ${data.description ?? res.status}`);
    return data.result as T;
  }

  async send(chatId: number, html: string, keyboard?: Keyboard) {
    const r = await this.call<{ message_id: number }>("sendMessage", {
      chat_id: chatId, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true },
      ...(keyboard && {
        reply_markup: {
          inline_keyboard: keyboard.map((row) => row.map((b) =>
            b.webApp ? { text: b.text, web_app: { url: b.webApp } } : { text: b.text, callback_data: b.data })),
        },
      }),
    });
    return r.message_id;
  }
  async answerCallback(id: string, text?: string) {
    // Un bouton trop ancien ne doit pas bloquer l'action elle-même.
    await this.call("answerCallbackQuery", { callback_query_id: id, text }).catch(() => {});
  }
  async download(fileId: string) {
    const f = await this.call<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId });
    if (!f.file_path || (f.file_size ?? 0) > MAX_FILE) throw new Error("Fichier indisponible ou trop lourd");
    let res: Response;
    try {
      res = await this.fetchFn(`https://api.telegram.org/file/bot${this.token}/${f.file_path}`, { signal: AbortSignal.timeout(60_000) });
    } catch { throw new Error("Téléchargement Telegram impossible"); }
    if (!res.ok) throw new Error(`Téléchargement Telegram : ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_FILE) throw new Error("Fichier trop lourd");
    return bytes;
  }
}

export type SimMessage = { id: number; chatId: number; from: "bot" | "user"; text: string; keyboard?: Keyboard; at: string };

/** Faux Telegram : garde les messages en mémoire, affichés par la page /simulateur. */
export class SimTelegram implements Telegram {
  messages: SimMessage[] = [];
  toasts: string[] = [];
  files = new Map<string, Uint8Array>();
  failNext = 0; // pour tester les pannes
  private n = 0;
  constructor(private now: () => Date) {}
  record(chatId: number, from: "bot" | "user", text: string, keyboard?: Keyboard) {
    this.messages.push({ id: ++this.n, chatId, from, text, keyboard, at: this.now().toISOString() });
    if (this.messages.length > 400) this.messages.shift();
    return this.n;
  }
  async send(chatId: number, html: string, keyboard?: Keyboard) {
    if (this.failNext > 0) { this.failNext--; throw new Error("Telegram simulé en panne"); }
    if (html.length > 4096) throw new Error("message trop long");
    for (const b of keyboard?.flat() ?? [])
      if (b.data && Buffer.byteLength(b.data) > 64) throw new Error("callback_data trop long");
    return this.record(chatId, "bot", html, keyboard);
  }
  async answerCallback(_id: string, text?: string) { if (text) this.toasts.push(text); }
  async download(fileId: string) {
    const f = this.files.get(fileId);
    if (!f) throw new Error("fichier inconnu");
    return f;
  }
}
