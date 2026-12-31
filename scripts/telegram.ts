/** npm run telegram -- ids      : affiche les identifiants de ceux qui ont écrit au bot
 *  npm run telegram -- brancher : relie le bot à APP_URL (webhook, commandes, bouton de menu) */
import { webhookSecret } from "@/lib/auth";
import { loadConfig } from "./common";

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
if (!token) { console.error("TELEGRAM_BOT_TOKEN manque dans .env.local (voir SETUP.md)."); process.exit(1); }
async function api(method: string, body: object = {}): Promise<any> {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((x) => x.json() as Promise<any>, () => ({ ok: false, description: "Telegram injoignable" }));
  if (!r.ok) { console.error(`${method} : ${r.description}`); process.exit(1); }
  return r.result;
}
switch (process.argv[2]) {
  case "ids": {
    // Telegram refuse de lire les messages tant que le bot est branché : on le débranche d'abord.
    if ((await api("getWebhookInfo")).url) {
      await api("deleteWebhook");
      console.log("Bot débranché le temps de lire les identifiants. Relance ensuite : npm run telegram -- brancher\n");
    }
    const seen = new Map<number, string>();
    for (const u of await api("getUpdates")) { const f = u.message?.from; if (f) seen.set(f.id, f.first_name); }
    if (!seen.size) console.log("Personne n'a encore écrit au bot. Envoyez-lui « bonjour » depuis les deux téléphones, puis relancez.");
    for (const [id, name] of seen) console.log(`${name} : ${id}`);
    break;
  }
  case "brancher": {
    const c = loadConfig();
    await api("setWebhook", { url: `${c.appUrl}/api/telegram`, secret_token: webhookSecret(c), allowed_updates: ["message", "callback_query"], max_connections: 5 });
    await api("setChatMenuButton", { menu_button: { type: "web_app", text: "Pit", web_app: { url: c.appUrl } } });
    // Les commandes ne sont visibles que dans la conversation de l'admin.
    await api("setMyCommands", {
      scope: { type: "chat", chat_id: c.adminId },
      commands: [["semaine", "Revoir et valider la semaine"], ["demain", "La leçon de demain"], ["themes", "Proposer 3 thèmes"], ["idees", "La boîte à idées"], ["remarque", "Une consigne durable"], ["mot", "Ajouter un mot"], ["progres", "Ses progrès"], ["admin", "Écran détaillé"], ["aide", "Aide"]]
        .map(([command, description]) => ({ command, description })),
    });
    console.log(`Bot branché sur ${c.appUrl}.`);
    break;
  }
  default: console.log("Usage : npm run telegram -- ids | brancher"); process.exit(1);
}
