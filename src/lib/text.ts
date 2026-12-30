/** Espaces insécables à la française, pour ne jamais couper « mot » ni « ? » en fin de ligne. */
export const fr = (s: string) => s.replace(/« /g, "«\u00a0").replace(/ ([»?!:;])/g, "\u00a0$1");
/** « 08:00 » → « 8 h », « 07:30 » → « 7 h 30 » */
export const hour = (t: string) => { const [h, m] = t.split(":"); return `${Number(h)}\u00a0h${m === "00" ? "" : `\u00a0${m}`}`; };
/** Coupe sans casser un émoji en deux (sinon Postgres et Telegram refusent le texte). */
export const clip = (s: string, n: number) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, "");
/** Empreinte courte d'un texte, pour reconnaître un bouton périmé. */
export const tag = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
