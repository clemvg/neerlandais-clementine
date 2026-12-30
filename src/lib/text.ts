/** Espaces insécables à la française, pour ne jamais couper « mot » ni « ? » en fin de ligne. */
export const fr = (s: string) => s.replace(/« /g, "«\u00a0").replace(/ ([»?!:;])/g, "\u00a0$1");
/** « 08:00 » → « 8 h », « 07:30 » → « 7 h 30 » */
export const hour = (t: string) => { const [h, m] = t.split(":"); return `${Number(h)}\u00a0h${m === "00" ? "" : `\u00a0${m}`}`; };
