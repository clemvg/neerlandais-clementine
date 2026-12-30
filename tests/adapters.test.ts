import { describe, expect, it, vi } from "vitest";
import { ChatLlm } from "@/adapters/llm";
import { RealTelegram } from "@/adapters/telegram";
import { SupabaseStorage } from "@/adapters/storage";

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  vi.fn(async (_url: any, _init?: any) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers }));
const req = { task: "photo" as const, system: "s", user: "u", data: {} };
const llm = (f: any) => new ChatLlm({ apiKey: "k", model: "m", baseUrl: "https://llm.test/v1/" }, f, 0);

describe("Mistral (réseau simulé)", () => {
  it("envoie le bon format, images comprises", async () => {
    const f = reply({ choices: [{ message: { content: "{}" } }] });
    expect(await llm(f).complete({ ...req, images: [{ mime: "image/png", bytes: new Uint8Array([1]) }] })).toBe("{}");
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://llm.test/v1/chat/completions");
    const body = JSON.parse(init.body);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[1].content[1].image_url.url).toBe("data:image/png;base64,AQ==");
  });
  it("classe les erreurs", async () => {
    await expect(llm(reply({}, 429, { "retry-after": "30" })).complete(req)).rejects.toMatchObject({ kind: "rate_limit", retryAfterMs: 30000 });
    await expect(llm(reply({}, 503)).complete(req)).rejects.toMatchObject({ kind: "unavailable" });
    await expect(llm(reply({}, 401)).complete(req)).rejects.toMatchObject({ kind: "config" });
    await expect(llm(reply({ choices: [] })).complete(req)).rejects.toMatchObject({ kind: "invalid" });
    await expect(llm(vi.fn(async () => { throw new Error("x"); })).complete(req)).rejects.toMatchObject({ kind: "unavailable" });
  });
});
describe("Telegram (réseau simulé)", () => {
  it("construit les boutons Mini App et ne divulgue jamais le jeton", async () => {
    const f = reply({ ok: true, result: { message_id: 5 } });
    expect(await new RealTelegram("SECRET", f as any).send(1, "a", [[{ text: "x", webApp: "https://a" }, { text: "y", data: "d" }]])).toBe(5);
    expect(JSON.parse(f.mock.calls[0]![1].body).reply_markup.inline_keyboard).toEqual([[{ text: "x", web_app: { url: "https://a" } }, { text: "y", callback_data: "d" }]]);
    const down = vi.fn(async (u: any) => { throw new Error(`échec ${u}`); });
    await expect(new RealTelegram("SECRET", down as any).send(1, "a")).rejects.toThrow(/^(?!.*SECRET)/);
  });
});
describe("Supabase Storage (réseau simulé)", () => {
  it("signe un lien temporaire", async () => {
    const f = reply({ signedURL: "/object/sign/media/a.jpg?token=t" });
    expect(await new SupabaseStorage("https://p.supabase.co", "k", f as any).signedUrl("a.jpg", 60)).toBe("https://p.supabase.co/storage/v1/object/sign/media/a.jpg?token=t");
  });
});
