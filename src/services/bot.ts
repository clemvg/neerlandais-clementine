import type { Ctx } from "@/lib/context";
import { json } from "@/adapters/db";
import { esc, MAX_FILE, type Keyboard } from "@/adapters/telegram";
import { roleOf } from "@/lib/auth";
import { addDays, brussels, frenchDate, mondayOf, nextMonday } from "@/lib/time";
import { addIdea, addMedia, addRemark, addWord, allowedMime, removeIdea } from "./ideas";
import { chooseTheme, enqueue, freeDates, getWeek } from "./jobs";
import { clip } from "@/lib/text";
import { approveAll, approveLesson, getLesson, lessonOn, lessonsBetween, requestRevision, undoContent, type LessonRow } from "./lessons";
import { getProgress } from "./progress";
import { UserError } from "./sessions";
import * as msg from "./messages";

type File = { file_id: string; file_size?: number; mime_type?: string };
export type TgUpdate = {
  update_id: number;
  message?: {
    message_id: number; from?: { id: number }; chat: { id: number; type: string };
    text?: string; caption?: string; media_group_id?: string; photo?: File[]; video?: File; document?: File;
  };
  callback_query?: { id: string; from: { id: number }; data?: string; message?: { chat: { id: number; type: string } } };
};
type State = { wait: "feedback"; lessonId: number } | { wait: "caption"; ideaIds: number[]; album?: string } | { wait: "album"; album: string; caption: string } | { wait: "remark" } | { wait: "word" };

export async function handleUpdate(ctx: Ctx, u: TgUpdate): Promise<void> {
  const from = u.callback_query?.from.id ?? u.message?.from?.id;
  const chat = u.callback_query ? u.callback_query.message?.chat : u.message?.chat;
  // Conversations privées avec les deux comptes autorisés, rien d'autre. Les inconnus n'ont aucune réponse.
  if (!from || !chat || chat.type !== "private" || chat.id !== from) return;
  const role = roleOf(ctx.config, from);
  if (!role) return;
  // Telegram renvoie parfois deux fois la même mise à jour.
  const fresh = await ctx.db.q("insert into once (key, created_at) values ($1, $2) on conflict do nothing returning key", [`tg:${u.update_id}`, ctx.now()]);
  if (!fresh.length) return;

  const say = (text: string, keyboard?: Keyboard) => ctx.telegram.send(from, text, keyboard);
  try {
    if (role === "student") await student(ctx, u, say);
    else if (u.callback_query) await adminButton(ctx, u.callback_query, say);
    else if (u.message) await adminMessage(ctx, u.message, say);
  } catch (e) {
    if (!(e instanceof UserError)) console.error("[bot]", e instanceof Error ? e.message : e);
    await say(e instanceof UserError ? esc(e.message) : "Oups, quelque chose a coincé. Réessaie dans un instant.").catch(() => {});
  }
}
type Say = (text: string, keyboard?: Keyboard) => Promise<number>;

async function student(ctx: Ctx, u: TgUpdate, say: Say) {
  if (u.callback_query) return ctx.telegram.answerCallback(u.callback_query.id);
  const text = u.message?.text?.trim() ?? "";
  const open: Keyboard = [[{ text: "Ouvrir Pit", webApp: ctx.config.appUrl }]];
  if (!text) { await say("Je ne lis que les textes. Écris-moi une envie, ou ouvre l'app !", open); return; }
  if (text.startsWith("/")) {
    await say(`Dag ${esc(ctx.config.studentName)} ! Moi, c'est Pit 🍊\nChaque jour, je t'apporte une petite leçon de néerlandais de Belgique.`, open);
    return;
  }
  await addIdea(ctx, "student", text);
  await say("C'est noté dans « Mes envies » 💚", [[{ text: "Voir mes envies", webApp: `${ctx.config.appUrl}/envies` }]]);
}

const setState = (ctx: Ctx, s: State | null) => s
  ? ctx.db.q("insert into bot_state (chat_id, state) values ($1, $2::text::jsonb) on conflict (chat_id) do update set state = excluded.state", [ctx.config.adminId, json(s)])
  : ctx.db.q("delete from bot_state where chat_id = $1", [ctx.config.adminId]);
async function getState(ctx: Ctx): Promise<State | null> {
  const [r] = await ctx.db.q<{ state: State }>("select state from bot_state where chat_id = $1", [ctx.config.adminId]);
  return r?.state ?? null;
}

async function adminMessage(ctx: Ctx, m: NonNullable<TgUpdate["message"]>, say: Say) {
  const file = m.photo?.at(-1) ?? m.video ?? m.document;
  if (file) return adminFile(ctx, m, file, say);
  const text = m.text?.trim();
  if (!text) { await say("Je prends les textes, photos et vidéos."); return; }

  if (text.startsWith("/")) {
    await setState(ctx, null);
    const [, cmd = "", arg = ""] = /^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/.exec(text) ?? [];
    return command(ctx, cmd.toLowerCase(), arg.trim(), say);
  }
  const state = await getState(ctx);
  await setState(ctx, null);
  switch (state?.wait) {
    case "feedback": {
      await requestRevision(ctx, state.lessonId, clip(text, 2000));
      await say("Je corrige et je te remontre la leçon. Rien ne part sans ta validation."); return;
    }
    case "caption":
      await ctx.db.q("update ideas set body = $2 where id = any(select jsonb_array_elements_text($1::text::jsonb)::int)", [json(state.ideaIds), clip(text, 1000)]);
      await say("Légende ajoutée 💡"); return;
    case "remark": return command(ctx, "remarque", text, say);
    case "word": return command(ctx, "mot", text, say);
  }
  const id = await addIdea(ctx, "admin", text);
  await say("💡 Ajouté à la boîte à idées.", [[{ text: "📌 Plutôt une remarque générale", data: `toremark:${id}` }, { text: "🗑 Supprimer", data: `delidea:${id}` }]]);
}

async function adminFile(ctx: Ctx, m: NonNullable<TgUpdate["message"]>, file: File, say: Say) {
  const mime = file.mime_type ?? (m.photo ? "image/jpeg" : m.video ? "video/mp4" : "");
  if (!allowedMime(mime)) { await say("Ce format n'est pas pris en charge. Envoie une photo (JPEG, PNG, WebP) ou une vidéo (MP4, MOV, WebM)."); return; }
  if ((file.file_size ?? 0) > MAX_FILE) { await say("Ce fichier dépasse 20 Mo. Envoie une version plus légère."); return; }
  const mediaId = await addMedia(ctx, await ctx.telegram.download(file.file_id), mime);
  // Un album arrive en plusieurs messages et une seule photo porte la légende : elle vaut pour toutes.
  const album = m.media_group_id;
  const state = album ? await getState(ctx) : null;
  const caption = m.caption?.trim() || (state?.wait === "album" && state.album === album ? state.caption : "");
  const id = await addIdea(ctx, "admin", caption, "idee", mediaId);
  const del: Keyboard = [[{ text: "🗑 Supprimer", data: `delidea:${id}` }]];
  const waiting = state?.wait === "caption" && state.album === album ? state.ideaIds : [];
  if (caption) {
    if (waiting.length) await ctx.db.q("update ideas set body = $2 where id = any(select jsonb_array_elements_text($1::text::jsonb)::int)", [json(waiting), clip(caption, 1000)]);
    await setState(ctx, album ? { wait: "album", album, caption } : null);
    await say("💡 Ajouté à la boîte à idées, avec sa légende.", del);
  } else { await setState(ctx, { wait: "caption", ideaIds: [...waiting, id], album }); await say("💡 Bien reçu. Écris-moi maintenant sa légende : c'est elle qui guide la leçon.", del); }
}

async function requestThemes(ctx: Ctx, weekStart: string, again: boolean) {
  // Une semaine restée bloquée (tâche abandonnée) peut repartir de zéro.
  await ctx.db.q(
    `update weeks set status = 'proposed' where start_date = $1::text::date and status = 'generating'
     and not exists (select 1 from jobs where status in ('queued','running') and type in ('plan','lesson') and (payload->>'weekId')::int = weeks.id)`, [weekStart]);
  const [w] = await ctx.db.q<{ status: string }>("select status from weeks where start_date = $1::text::date", [weekStart]);
  if (w?.status === "generating") throw new UserError("La semaine est déjà en préparation.");
  if (!(await freeDates(ctx, weekStart)).length) throw new UserError("La semaine prochaine est déjà complète. Revois-la avec /semaine.");
  await enqueue(ctx.db, ctx.now(), "themes", { weekStart, again });
}

export async function weekMessage(ctx: Ctx, start: string, heading = "🗓 Ta semaine") {
  const [w] = await ctx.db.q<{ theme: string | null }>("select theme from weeks where start_date = $1::text::date", [start]);
  return msg.week(ctx.config.appUrl, start, w?.theme ?? null, await lessonsBetween(ctx.db, start, addDays(start, 6)), heading, ctx.now());
}
const showLesson = (ctx: Ctx, say: Say, l: LessonRow, heading: string) => { const m = msg.lessonPreview(ctx.config.appUrl, l, heading); return say(m.text, m.keyboard); };

async function command(ctx: Ctx, cmd: string, arg: string, say: Say) {
  const today = brussels(ctx.now()).date;
  switch (cmd) {
    case "semaine": {
      // Ce qui reste cette semaine, puis la suivante si elle existe déjà.
      const starts = [mondayOf(today), nextMonday(today)];
      let shown = 0;
      for (const [i, s] of starts.entries()) {
        const upcoming = (await lessonsBetween(ctx.db, s, addDays(s, 6))).filter((l) => l.date > today);
        if (!upcoming.length) continue;
        const m = await weekMessage(ctx, s, i ? "🗓 La semaine prochaine" : "🗓 Cette semaine");
        await say(m.text, m.keyboard); shown++;
      }
      if (!shown) await say("Aucune leçon à venir. Lance /themes pour préparer la prochaine semaine.");
      return;
    }
    case "demain": {
      const l = await lessonOn(ctx.db, addDays(today, 1));
      if (l) await showLesson(ctx, say, l, "🌙 La leçon de demain");
      else await say("Pas de leçon prévue demain : une révision partira.");
      return;
    }
    case "themes": {
      // Toujours la semaine suivante ; si elle est déjà remplie, les jours pris sont conservés.
      await requestThemes(ctx, nextMonday(today), false);
      await say("Je cherche trois thèmes…"); return;
    }
    case "remarque":
      if (!arg) { await setState(ctx, { wait: "remark" }); await say("Écris ta remarque : elle vaudra pour toutes les prochaines leçons."); return; }
      await addRemark(ctx, arg);
      await say("📌 Retenu pour toutes les prochaines leçons."); return;
    case "mot": {
      if (!arg) { await setState(ctx, { wait: "word" }); await say("Écris le mot comme ceci : <i>de fiets = le vélo</i>"); return; }
      const w = await addWord(ctx, arg);
      await say(w ? `📚 <b>${esc(w.nl)}</b>${w.fr ? ` (${esc(w.fr)})` : ""} sera glissé dans une prochaine leçon.` : "Il me faut au moins le mot néerlandais."); return;
    }
    case "idees": {
      const list = await ctx.db.q<{ author: string; body: string; media_id: number | null }>("select author, body, media_id from ideas where used_at is null order by id desc limit 20");
      await say(list.length ? `💡 <b>Boîte à idées</b>\n${list.map((i) => `• ${i.media_id ? "📷 " : ""}${esc(clip(i.body, 120)) || "<i>sans légende</i>"}${i.author === "student" ? ` 💚 ${esc(ctx.config.studentName)}` : ""}`).join("\n")}` : "La boîte à idées est vide. Envoie-moi un texte, une photo ou une vidéo.",
        [[{ text: "🛠 Gérer", webApp: `${ctx.config.appUrl}/admin?onglet=idees` }]]);
      return;
    }
    case "progres": {
      const m = msg.progress(ctx.config.studentName, await getProgress(ctx.db, today));
      await say(m.text, [[{ text: "🛠 Détail", webApp: `${ctx.config.appUrl}/admin?onglet=progres` }]]); return;
    }
    case "admin": await say("L'écran admin, c'est par ici.", [[{ text: "🛠 Ouvrir", webApp: `${ctx.config.appUrl}/admin` }]]); return;
    default: await say(msg.HELP);
  }
}

async function adminButton(ctx: Ctx, cb: NonNullable<TgUpdate["callback_query"]>, say: Say) {
  const [action, a = "", b = "", c = ""] = (cb.data ?? "").split(":");
  const id = Number(a);
  const ok = (t?: string) => ctx.telegram.answerCallback(cb.id, t);
  try {
    switch (action) {
      case "theme": {
        const theme = await chooseTheme(ctx, id, Number(b), c);
        await ok("C'est parti !");
        await say(`🍊 <b>${esc(theme)}</b> : je prépare la semaine. Tu recevras tout pour validation, compte quelques minutes.`); return;
      }
      case "themes": await requestThemes(ctx, (await getWeek(ctx.db, id)).start_date, true); return ok("Je cherche…");
      case "ok": {
        const l = await approveLesson(ctx, id, b);
        await ok("Validée ✅");
        await say(`✅ « ${esc(l.content.title)} » partira ${frenchDate(l.date)}.`); return;
      }
      case "okall": {
        if (!/^\d{4}-\d\d-\d\d$/.test(a)) return ok();
        const { approved: n, skipped } = await approveAll(ctx, a, addDays(a, 6), parseInt(b, 36) || 0);
        await ok(`${n} validée(s)`);
        await say((n ? `✅ ${n} leçon${n > 1 ? "s" : ""} validée${n > 1 ? "s" : ""}.` : "Rien de validé.") + (skipped ? `\n${skipped} à relire, modifiée${skipped > 1 ? "s" : ""} depuis ce message : /semaine` : "")); return;
      }
      case "day": await ok(); await showLesson(ctx, say, await getLesson(ctx.db, id), "📖 Leçon"); return;
      case "edit": {
        const l = await getLesson(ctx.db, id);
        await setState(ctx, { wait: "feedback", lessonId: id });
        await ok();
        await say(`Dis-moi ce qu'il faut changer dans « ${esc(l.content.title)} », avec tes mots.\n<i>Exemple : trop facile, ajoute deux phrases au passé et enlève l'exercice 4.</i>`); return;
      }
      case "undo": await undoContent(ctx, id); await ok("Version précédente"); await showLesson(ctx, say, await getLesson(ctx.db, id), "↩️ Version précédente rétablie"); return;
      case "keep": {
        const [j] = await ctx.db.q<{ payload: { feedback?: string } }>("select payload from jobs where id = $1 and type = 'revise'", [id]);
        if (j?.payload.feedback) await addRemark(ctx, j.payload.feedback);
        return ok("Retenu pour la suite 📌");
      }
      case "retry": {
        const r = await ctx.db.q("update jobs set status = 'queued', attempts = 0, run_after = $2 where id = $1 and status = 'failed' returning id", [id, ctx.now()]);
        return ok(r.length ? "Je réessaie" : "Déjà relancé");
      }
      case "toremark": {
        const [i] = await ctx.db.q<{ body: string }>("select body from ideas where id = $1 and author = 'admin'", [id]);
        if (i) { await addRemark(ctx, i.body); await removeIdea(ctx, id); }
        return ok("📌 Remarque retenue");
      }
      case "delidea": await removeIdea(ctx, id); return ok("Supprimé");
      case "rep": await ctx.db.q("update reports set handled = true where id = $1", [id]); return ok("Merci !");
      default: return ok();
    }
  } catch (e) {
    await ok(e instanceof UserError ? e.message.slice(0, 190) : undefined);
    throw e;
  }
}
