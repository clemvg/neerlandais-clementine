/** Dates et heures belges. Tout le reste de l'app manipule 'YYYY-MM-DD' et 'HH:MM'. */
const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Brussels", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

export function brussels(now: Date): { date: string; time: string } {
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Instant UTC correspondant à une heure belge (utile à la simulation et aux tests). */
export function fromBrussels(date: string, time: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  for (const offset of [1, 2]) {
    const d = new Date(guess.getTime() - offset * 3600_000);
    const b = brussels(d);
    if (b.date === date && b.time === time) return d;
  }
  return new Date(guess.getTime() - 3600_000); // heure inexistante (nuit du passage à l'été)
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 1 = lundi … 7 = dimanche */
export function weekday(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay() || 7;
}
export const mondayOf = (date: string) => addDays(date, 1 - weekday(date));
export const nextMonday = (date: string) => addDays(mondayOf(date), 7);

export function frenchDate(date: string): string {
  return new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
    .format(new Date(`${date}T12:00:00Z`));
}
