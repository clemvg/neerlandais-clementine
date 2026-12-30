// Parcours complet dans un vrai navigateur, sur le build de production, en simulation.
// Usage : npm run build && npm run test:e2e   (Playwright doit être disponible : local ou global)
import { spawn, execSync } from "node:child_process";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const load = () => { try { return createRequire(import.meta.url)("playwright"); } catch { return createRequire(path.join(execSync("npm root -g").toString().trim(), "x.js"))("playwright"); } };
const { chromium } = load();

const PORT = 3100, BASE = `http://localhost:${PORT}`, SHOTS = "docs/captures";
const data = fs.mkdtempSync(path.join(os.tmpdir(), "pit-e2e-"));
const env = { ...process.env, LOCAL_DATA_DIR: data, APP_URL: BASE };
for (const k of ["TELEGRAM_BOT_TOKEN", "DATABASE_URL", "LLM_API_KEY", "VERCEL"]) delete env[k];
const server = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], { env, stdio: ["ignore", "ignore", "pipe"] });
let log = ""; server.stderr.on("data", (d) => (log += d));
const problems = [];
const step = (t) => console.log("✓", t);

const sim = async (body) => { const r = await fetch(`${BASE}/api/sim`, { method: "POST", body: JSON.stringify(body) }); assert.equal(r.status, 200); return r.json(); };
const rpc = (auth, action, input = {}) => fetch(`${BASE}/api/rpc/${action}`, { method: "POST", headers: { Authorization: `tma ${auth}` }, body: JSON.stringify(input) });
const lastOf = (s, id) => s.messages.filter((m) => m.chatId === id && m.from === "bot").at(-1);
const find = (s, id, label) => s.messages.filter((m) => m.chatId === id).flatMap((m) => m.keyboard?.flat() ?? []).filter((b) => b.text.includes(label)).at(-1);

let browser;
try {
  for (let i = 0; ; i++) { try { await fetch(BASE); break; } catch { if (i > 60) throw new Error("serveur muet " + log); await new Promise((r) => setTimeout(r, 250)); } }
  let s = await sim({ op: "goto", days: 0, time: "08:00" });
  assert.match(lastOf(s, s.studentId).text, /Goeiemorgen/);
  step("message du matin envoyé");

  // --- Sécurité HTTP ---
  const { auth } = s;
  assert.equal((await fetch(`${BASE}/api/rpc/home`, { method: "POST" })).status, 401);
  assert.equal((await rpc(auth.student.replace("2002", "1001"), "me")).status, 401);
  for (const a of ["admin.lessons", "admin.lesson", "admin.save", "admin.approve", "admin.approveAll", "admin.undo", "admin.revise", "admin.ideas", "admin.ideas.add", "admin.ideas.remove", "admin.notes", "admin.word.add", "admin.word.remove", "admin.remark.add", "admin.remark.remove", "admin.progress", "admin.report.done", "settings.admin"])
    assert.equal((await rpc(auth.student, a, { id: 1 })).status, 403, a);
  assert.equal((await rpc(auth.student, "toString")).status, 404);
  assert.equal((await rpc(auth.student, "settings.student", { reviewTime: "18:00" })).status, 400);
  assert.equal((await fetch(`${BASE}/api/cron`, { method: "POST" })).status, 401);
  assert.equal((await fetch(`${BASE}/api/telegram`, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await fetch(`${BASE}/api/media/1?exp=9999999999&sig=00`)).status, 403);
  assert.equal((await fetch(`${BASE}/api/cron`, { method: "POST", headers: { Authorization: "Bearer cron-local" } })).status, 200);
  step("accès refusés sans identité, à l'élève sur les fonctions admin, et sans secrets");

  browser = await chromium.launch();
  const phone = async (width = 390, height = 800) => {
    const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-BE" });
    const p = await c.newPage();
    p.on("console", (m) => m.type() === "error" && problems.push(m.text())); p.on("pageerror", (e) => problems.push(String(e)));
    return p;
  };
  const open = (p, who, url = "/") => p.goto(`${BASE}${url}#sim=1&tgWebAppData=${encodeURIComponent(s.auth[who])}`);
  const shot = async (p, name) => {
    await p.waitForTimeout(550);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `débordement horizontal : ${name}`);
    await p.screenshot({ path: `${SHOTS}/${name}.png` });
  };

  // --- Élève ---
  const p = await phone();
  await open(p, "student"); await p.getByRole("link", { name: "Commencer" }).waitFor(); await shot(p, "01-accueil");
  await p.getByRole("link", { name: "Commencer" }).click();
  await p.getByRole("button", { name: "C'est parti" }).waitFor(); await shot(p, "02-introduction");
  await p.getByRole("button", { name: "C'est parti" }).click();

  const answer = async (ex, right) => {
    const chip = (box, t) => p.getByRole("group", { name: box }).getByRole("button", { name: t, exact: true });
    if (ex.type === "mcq") { const i = right ? ex.correct[0] : ex.options.findIndex((_, k) => !ex.correct.includes(k)); await p.getByRole("radio", { name: ex.options[i], exact: true }).click(); }
    if (ex.type === "cloze") await p.getByLabel("Mot manquant").fill(right ? ex.answers[0] : "fout");
    if (ex.type === "order") {
      const norm = (x) => x.toLowerCase().replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim();
      if (!right) await chip("Mots disponibles", ex.tokens[0]).first().click();
      else { let rest = norm(ex.answers[0]); const left = [...ex.tokens];
        while (rest) { const t = left.filter((x) => (rest + " ").startsWith(norm(x) + " ")).sort((a, b) => b.length - a.length)[0]; assert.ok(t, rest); left.splice(left.indexOf(t), 1); rest = rest.slice(norm(t).length).trim(); await p.getByRole("group", { name: "Mots disponibles" }).locator("button:enabled", { hasText: new RegExp(`^${t}$`) }).first().click(); } }
    }
    if (ex.type === "match") { const words = ex.pairs.map((x) => x.word); if (!right) words.reverse();
      for (const [i, w] of words.entries()) { await p.getByRole("button", { name: `Image ${i + 1}` }).click(); await chip("Mots à associer", w).click(); } }
  };
  const playAll = async (bad, shots = {}) => {
    const { data: l } = await (await rpc(s.auth.student, "session")).json();
    for (const [i, { exercise: ex, warmup }] of l.items.entries()) {
      await p.getByRole("heading", { name: ex.prompt, exact: true }).waitFor();
      if (shots[`avant-${i}`]) await shot(p, shots[`avant-${i}`]);
      await answer(ex, !bad.includes(i));
      if (shots[i]) await shot(p, shots[i]);
      await p.getByRole("button", { name: "Vérifier" }).click();
      const next = p.getByRole("button", { name: /Continuer|Terminer/ }); await next.waitFor();
      assert.equal(await p.locator(".verdict.ok").count(), bad.includes(i) ? 0 : 1, `exercice ${i} ${ex.prompt}`);
      if (shots[`apres-${i}`]) await shot(p, shots[`apres-${i}`]);
      if (bad.includes(i) && i === bad[0] && !warmup) { await p.getByRole("button", { name: "Signaler" }).click(); await p.getByLabel("Commentaire").fill("Je ne comprends pas la consigne"); await p.getByRole("button", { name: "Envoyer" }).click(); await p.getByText("c'est signalé").waitFor(); }
      await next.click();
    }
    return l;
  };
  await playAll([1, 2, 3], { 0: "03-images", "apres-1": "04-erreur", 3: "05-phrase", 5: "06-trou", "apres-5": "07-correct" });
  await p.getByText("jour de suite").waitFor(); await shot(p, "08-fin");
  await p.getByRole("button", { name: "Voir ma clémentine" }).click(); await p.getByText("C'est fait pour aujourd'hui").waitFor(); await shot(p, "09-accueil-fait");
  s = await sim({ op: "state" });
  assert.match(lastOf(s, s.adminId).text, /signale un exercice/);
  step("leçon complète jouée au doigt, 3 erreurs, signalement reçu par l'admin, flamme à 1");

  await p.getByRole("link", { name: "Mes envies" }).click();
  await p.getByRole("radio", { name: "Une situation" }).click(); await p.getByLabel("Ton envie").fill("Téléphoner au plombier"); await p.getByRole("button", { name: "Ajouter" }).click();
  await p.getByText("Téléphoner au plombier").waitFor(); await shot(p, "10-envies");
  await p.getByRole("link", { name: "Réglages" }).click(); await p.getByLabel("Message du jour").selectOption("07:30"); await p.getByText("Enregistré.").waitFor(); await shot(p, "11-reglages");
  step("envies et réglages");

  // --- Lendemain : les erreurs reviennent, sauf l'exercice signalé ; reprise après coupure ---
  s = await sim({ op: "goto", days: 1, time: "07:30" });
  assert.match(lastOf(s, s.studentId).text, /1 jour de suite/);
  await open(p, "student", "/lecon?j=2"); await p.getByRole("button", { name: "C'est parti" }).click();
  await p.getByText("On reprend une erreur").waitFor(); await shot(p, "12-reprise");
  const l2 = (await (await rpc(s.auth.student, "session")).json()).data;
  assert.deepEqual(l2.items.map((i) => i.warmup).slice(0, 3), [true, true, false]);
  await answer(l2.items[0].exercise, true);
  await p.route("**/api/rpc/answer", (r) => r.abort());
  await p.getByRole("button", { name: "Vérifier" }).click(); await p.getByRole("button", { name: "Continuer" }).waitFor();
  await p.waitForTimeout(300); await p.unroute("**/api/rpc/answer"); await p.waitForTimeout(1800);
  await p.reload(); await p.getByRole("heading", { name: l2.items[1].exercise.prompt, exact: true }).waitFor();
  step("erreurs de la veille en tête, réponse sauvée malgré une coupure réseau, reprise au bon endroit");
  problems.splice(0, problems.length, ...problems.filter((x) => !x.includes("ERR_FAILED")));

  // --- Admin ---
  const a = await phone();
  await open(a, "admin", "/admin"); await a.getByRole("button", { name: /Tout valider/ }).waitFor(); await shot(a, "20-admin-lecons");
  await a.locator(".list a").nth(3).click(); await a.getByRole("heading", { name: "Contenu" }).waitFor();
  await a.locator("details").nth(1).locator("summary").click(); await shot(a, "21-admin-edition");
  await a.getByLabel("Titre").fill("Un titre retouché"); await a.getByRole("button", { name: "Enregistrer" }).click(); await a.getByText("Modifications enregistrées.").waitFor();
  await a.getByRole("button", { name: "Valider" }).click(); await a.getByText("Leçon validée.").waitFor();
  await a.getByLabel("Titre").fill(""); await a.getByRole("button", { name: "Enregistrer" }).click(); await a.getByText(/title :/).waitFor(); await a.reload();
  await a.getByRole("heading", { name: "Un titre retouché" }).waitFor();
  await a.getByRole("link", { name: "Voir comme elle" }).click(); await a.getByText("Aperçu : rien n'est enregistré").waitFor(); await shot(a, "22-apercu");
  for (const [t, n] of [["idees", "23-admin-idees"], ["mots", "24-admin-mots"], ["progres", "25-admin-progres"], ["reglages", "26-admin-reglages"]]) { await a.goto(`${BASE}/admin?onglet=${t}`); await a.locator("h1").waitFor(); await shot(a, n); }
  step("écran admin : liste, édition, validation, refus d'un titre vide, aperçu, onglets");

  // --- Bot : semaine complète dans le simulateur ---
  const d = await browser.newPage({ viewport: { width: 1360, height: 960 }, deviceScaleFactor: 2 });
  d.on("pageerror", (e) => problems.push(String(e)));
  await d.goto(`${BASE}/simulateur`);
  const chat = d.locator('.chat[data-who="admin"]');
  await chat.getByLabel("Message de").fill("Les marchés de Gand"); await chat.getByRole("button", { name: "Envoyer" }).click(); await chat.getByText("Ajouté à la boîte à idées").waitFor();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await chat.locator('input[type="file"]').setInputFiles({ name: "p.png", mimeType: "image/png", buffer: png });
  await chat.getByLabel("Message de").fill("Notre pique-nique"); await chat.getByRole("button", { name: "Envoyer" }).click(); await chat.getByText("avec sa légende").waitFor();
  await d.getByRole("button", { name: "Dimanche, 10 h" }).click(); await chat.getByText("Thème de la semaine").waitFor();
  await d.screenshot({ path: `${SHOTS}/30-simulateur-themes.png` });
  await chat.locator(".kb button", { hasText: /^1\./ }).last().click(); await chat.getByText("La semaine est prête").waitFor();
  await chat.locator(".kb button", { hasText: /lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche/ }).last().click(); await chat.getByText("📖 Leçon").waitFor();
  await chat.locator(".kb button", { hasText: "Modifier" }).last().click(); await chat.getByText("Dis-moi ce qu'il faut changer").waitFor();
  await chat.getByLabel("Message de").fill("Plus de phrases au passé"); await chat.getByRole("button", { name: "Envoyer" }).click(); await chat.getByText("✨ Leçon corrigée").waitFor();
  await chat.locator(".kb button", { hasText: "Voir comme elle" }).last().click(); await d.frameLocator("iframe").getByText("Aperçu : rien").waitFor();
  await d.waitForTimeout(500); await d.screenshot({ path: `${SHOTS}/31-simulateur-correction.png` });
  await chat.locator(".kb button", { hasText: "Tout valider" }).last().click(); await chat.getByText(/leçons? validées?\./).last().waitFor();
  step("bot : idée, photo, thèmes, génération, correction en langage naturel, aperçu, validation");

  // --- Petit écran ---
  const small = await phone(320, 568);
  s = await sim({ op: "state" }); await open(small, "student"); await small.locator(".wheel").waitFor(); await shot(small, "40-petit-ecran");
  await small.goto(`${BASE}/lecon`); await small.locator(".play").waitFor(); assert.ok(await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const stranger = await phone(); await stranger.goto(BASE); await stranger.getByText("Rendez-vous dans Telegram").waitFor();
  problems.splice(0, problems.length, ...problems.filter((x) => !x.includes("401")));
  step("écran de 320 px sans débordement, visiteur sans identité bloqué");

  assert.deepEqual(problems, []); assert.ok(!/Error|rpc\]|bot\]/.test(log), log);
  console.log("Parcours complet réussi, aucune erreur dans la console.");
} catch (e) { console.error("ÉCHEC", e, problems, log); process.exitCode = 1; }
finally { await browser?.close(); server.kill(); fs.rmSync(data, { recursive: true, force: true }); }
