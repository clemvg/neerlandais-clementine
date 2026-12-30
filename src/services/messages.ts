import { esc, type Keyboard } from "@/adapters/telegram";
import { frenchDate } from "@/lib/time";
import { clip, tag } from "@/lib/text";
import { versionOf, type LessonRow } from "./lessons";
import type { Theme } from "./generation";
import type { Progress } from "./progress";
import type { Exercise } from "@/lib/lesson";
import { CATALOG } from "@/lib/images";

export type Message = { text: string; keyboard?: Keyboard };
const STATUS = { draft: "🕓 à valider", approved: "✅ validée", missed: "⏭ non envoyée" } as const;
const plural = (n: number, s: string) => `${n} ${s}${n > 1 ? "s" : ""}`;
export const flame = (n: number) => (n > 0 ? `🔥 ${plural(n, "jour")} de suite` : "🔥 Allume ta flamme aujourd'hui");

export function daily(appUrl: string, name: string, streak: number, title: string, count: number, review: boolean): Message {
  return {
    text: `Goeiemorgen ${esc(name)} ! 🍊\n${flame(streak)}\n\n<b>${esc(title)}</b>\n${plural(count, "exercice")}, 5 à 10 minutes${review ? ", pour réviser en douceur" : ""}.`,
    keyboard: [[{ text: "Commencer", webApp: `${appUrl}/lecon` }]],
  };
}
export function reminder(appUrl: string, name: string, streak: number, started: boolean): Message {
  const hook = streak > 0 ? `Ta flamme de ${plural(streak, "jour")} t'attend.` : "Cinq minutes suffisent pour allumer ta flamme.";
  return {
    text: `Dag ${esc(name)} ! ${hook}\n${started ? "Ta leçon est déjà commencée, il ne reste qu'à la finir." : "Il reste un peu de temps pour la leçon du jour."}`,
    keyboard: [[{ text: started ? "Continuer" : "Commencer", webApp: `${appUrl}/lecon` }]],
  };
}

export function themes(weekId: number, weekStart: string, list: Theme[], again: boolean): Message {
  return {
    text: `🗓 <b>Thème de la semaine du ${frenchDate(weekStart)}</b>\n${again ? "Voici trois autres idées :" : "Lequel choisis-tu ?"}\n\n` +
      list.map((t, i) => `${i + 1}. <b>${esc(t.title)}</b>${t.why ? `\n${esc(t.why)}` : ""}`).join("\n\n"),
    keyboard: [...list.map((t, i) => [{ text: clip(`${i + 1}. ${t.title}`, 60), data: `theme:${weekId}:${i}:${tag(t.title)}` }]), [{ text: "🔄 Trois autres thèmes", data: `themes:${weekId}` }]],
  };
}

export function exerciseLine(e: Exercise): string {
  switch (e.type) {
    case "mcq": return `QCM · ${e.prompt}${e.question ? ` (${e.question})` : ""} → ${e.correct.map((i) => e.options[i]).join(" / ")}`;
    case "order": return `Ordre · ${e.answers[0]}`;
    case "cloze": return `Trou · ${e.text.replace("___", `[${e.answers.join(" / ")}]`)}`;
    case "match": return `Images · ${e.pairs.map((p) => p.word + (CATALOG[p.image] ? "" : " (photo)")).join(", ")}`;
  }
}

export function lessonPreview(appUrl: string, l: LessonRow, heading: string, opts: { keepJobId?: number } = {}): Message {
  const head = `${heading}\n<b>${esc(l.content.title)}</b>\n${frenchDate(l.date)} · ${l.content.level} · ${STATUS[l.status]}\n\n${esc(l.content.intro)}\n`;
  let text = head;
  for (const [i, e] of l.content.exercises.entries()) {
    const line = `\n${i + 1}. ${esc(exerciseLine(e))}`;
    if (text.length + line.length > 3900) { text += "\n…"; break; }
    text += line;
  }
  return {
    text,
    keyboard: [
      [...(l.status === "draft" ? [{ text: "✅ Valider", data: `ok:${l.id}:${versionOf(l)}` }] : []), { text: "✏️ Modifier", data: `edit:${l.id}` }],
      [{ text: "👀 Voir comme elle", webApp: `${appUrl}/lecon?apercu=${l.id}` }, { text: "🛠 Détail", webApp: `${appUrl}/admin/lecon/${l.id}` }],
      ...(l.previous_content ? [[{ text: "↩️ Version précédente", data: `undo:${l.id}` }]] : []),
      ...(opts.keepJobId ? [[{ text: "📌 Retenir cette remarque pour la suite", data: `keep:${opts.keepJobId}` }]] : []),
    ],
  };
}

export function week(appUrl: string, start: string, theme: string | null, lessons: LessonRow[], heading: string, now: Date): Message {
  const drafts = lessons.filter((l) => l.status === "draft").length;
  return {
    text: `${heading}\n<b>${esc(theme ?? "Sans thème")}</b>, semaine du ${frenchDate(start)}\n\n` +
      (lessons.length ? lessons.map((l) => `${STATUS[l.status].slice(0, 2)} ${frenchDate(l.date)} : ${esc(l.content.title)}`).join("\n") : "Aucune leçon pour l'instant.") +
      `\n\n${drafts ? `${plural(drafts, "leçon")} à valider. Sans validation, une révision part à la place.` : "Rien à valider."}`,
    keyboard: [
      ...(drafts ? [[{ text: `✅ Tout valider (${drafts})`, data: `okall:${start}:${now.getTime().toString(36)}` }]] : []),
      ...lessons.map((l) => [{ text: `${STATUS[l.status].slice(0, 2)} ${frenchDate(l.date)}`, data: `day:${l.id}` }]),
      [{ text: "🛠 Ouvrir l'écran admin", webApp: `${appUrl}/admin` }],
    ],
  };
}

export function progress(name: string, p: Progress): Message {
  const pct = (n: number | null) => (n === null ? "pas encore de données" : `${n} % de bonnes réponses`);
  return {
    text: `📈 <b>Progrès de ${esc(name)}</b>\n${flame(p.streak)}\nLeçons terminées : ${p.lessonsDone} sur ${p.lessonsSent}\n7 derniers jours : ${pct(p.rate7)}\n30 derniers jours : ${pct(p.rate30)}\nErreurs à revoir : ${p.errors.active}, acquises : ${p.errors.resolved}` +
      (p.frequent.length ? `\n\n<b>Erreurs fréquentes</b>\n${p.frequent.map((f) => `• ${esc(f.focus)} : ${f.wrong} sur ${f.total}`).join("\n")}` : ""),
  };
}

export function report(id: number, name: string, e: Exercise, comment: string): Message {
  return {
    text: `🚩 <b>${esc(name)} signale un exercice</b>\n${esc(exerciseLine(e)).slice(0, 1500)}${comment ? `\n\n« ${esc(comment)} »` : ""}`,
    keyboard: [[{ text: "✅ Traité", data: `rep:${id}` }]],
  };
}

export function jobFailed(id: number, type: string, payload: any, error: string): Message {
  const what: Record<string, string> = {
    themes: "les thèmes", plan: "le plan de la semaine", lesson: `la leçon du ${payload.date ? frenchDate(payload.date) : "jour"}`, revise: "la correction demandée",
  };
  return {
    text: `⚠️ Je n'ai pas réussi à préparer ${what[type] ?? "une tâche"}.\n${esc(error).slice(0, 500)}\n\nSi rien n'est validé, une leçon de révision partira.`,
    keyboard: [[{ text: "🔁 Réessayer", data: `retry:${id}` }]],
  };
}

export const HELP = `<b>Ce que je sais faire</b>
/semaine : revoir et valider la semaine
/demain : la leçon de demain
/themes : proposer 3 thèmes maintenant
/idees : la boîte à idées
/remarque <i>texte</i> : une consigne pour toutes les prochaines leçons
/mot <i>de fiets = le vélo</i> : un mot à lui apprendre
/progres : ses progrès et ses erreurs
/admin : l'écran détaillé

Tout autre message, photo ou vidéo (20 Mo max) part dans la boîte à idées.`;
