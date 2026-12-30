/** Dessins maison : Pit la clémentine, et la roue de 7 quartiers (un par jour). */
type Mood = "content" | "bravo" | "oups" | "dodo";

export function Pit({ mood = "content", size = 96 }: { mood?: Mood; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" className={`pit pit-${mood}`}>
      <ellipse cx="60" cy="112" rx="30" ry="4" fill="#143a2b" opacity=".12" />
      <path d="M60 24c-3-9-2-14 3-19" stroke="#143a2b" strokeWidth="4" strokeLinecap="round" fill="none" />
      <path d="M62 17c10-13 27-13 36-6-7 11-24 16-36 6z" fill="#1f7a4a" />
      <path d="M68 15c9-4 17-5 25-3" stroke="#eaf3e3" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".7" />
      <path d="M60 23c30-4 50 15 50 43s-22 44-50 44-50-16-50-44 20-47 50-43z" fill="#ff8a1f" />
      <path d="M24 52c4-10 12-17 22-19" stroke="#ffc07a" strokeWidth="6" strokeLinecap="round" fill="none" />
      {[[92, 58], [98, 72], [88, 90], [26, 84], [36, 97]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.8" fill="#d9660a" />)}
      {mood === "dodo" ? (
        <g stroke="#143a2b" strokeWidth="4" strokeLinecap="round" fill="none"><path d="M36 65q7 5 14 0M70 65q7 5 14 0" /><path d="M55 81h10" /></g>
      ) : mood === "oups" ? (
        <g fill="#143a2b"><circle cx="43" cy="64" r="5" /><circle cx="77" cy="64" r="5" />
          <path d="M34 53l13-4M86 53l-13-4M50 85q10-7 20 0" stroke="#143a2b" strokeWidth="4" strokeLinecap="round" fill="none" /></g>
      ) : mood === "bravo" ? (
        <g><path d="M36 66q7-10 14 0M70 66q7-10 14 0" stroke="#143a2b" strokeWidth="4.5" strokeLinecap="round" fill="none" />
          <path d="M44 77h32c0 24-32 24-32 0z" fill="#143a2b" /><path d="M52 89c5-5 12-5 16 0-4 6-12 6-16 0z" fill="#ff6d8c" /></g>
      ) : (
        <g><circle cx="43" cy="64" r="5.5" fill="#143a2b" /><circle cx="77" cy="64" r="5.5" fill="#143a2b" /><circle cx="45" cy="62" r="1.8" fill="#fff" /><circle cx="79" cy="62" r="1.8" fill="#fff" />
          <path d="M48 79q12 11 24 0" stroke="#143a2b" strokeWidth="4" strokeLinecap="round" fill="none" /></g>
      )}
      <g fill="#ff5d3a" opacity=".45"><circle cx="31" cy="76" r="6" /><circle cx="89" cy="76" r="6" /></g>
    </svg>
  );
}

const LETTERS = ["L", "M", "M", "J", "V", "S", "D"];
const NAMES = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
export type WheelDay = { done: boolean; today: boolean; past: boolean };

export function Wheel({ days, streak }: { days: WheelDay[]; streak: number }) {
  const label = `Semaine : ${days.filter((d) => d.done).length} leçon(s) faite(s) sur 7. ${days.map((d, i) => `${NAMES[i]} ${d.done ? "fait" : d.today ? "aujourd'hui" : d.past ? "manqué" : "à venir"}`).join(", ")}`;
  const at = (r: number, deg: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${(150 + r * Math.cos(a)).toFixed(1)} ${(150 + r * Math.sin(a)).toFixed(1)}`; };
  return (
    <svg viewBox="0 0 300 300" className="wheel" role="img" aria-label={label}>
      <circle cx="150" cy="150" r="146" fill="#ff8a1f" /><circle cx="150" cy="150" r="135" fill="#fff6e6" />
      {days.map((d, i) => {
        const a0 = (i * 360) / 7, a1 = a0 + 360 / 7, mid = (a0 + a1) / 2, g = 2.6;
        const path = `M${at(60, a0 + g * 2)} L${at(120, a0 + g)} Q${at(134, a0 + 5)} ${at(130, a0 + 13)} A130 130 0 0 1 ${at(130, a1 - 13)} Q${at(134, a1 - 5)} ${at(120, a1 - g)} L${at(60, a1 - g * 2)} A60 60 0 0 0 ${at(60, a0 + g * 2)}Z`;
        const [x, y] = at(97, mid).split(" ");
        return (
          <g key={i} className={d.done ? "seg done" : d.today ? "seg now" : "seg"} style={{ animationDelay: `${i * 60}ms` }}>
            <path d={path} />
            {d.done && [-11, 0, 11].map((o, k) => <path key={k} className="pulp" d={`M${at(71, mid + o)} L${at(80, mid + o)}`} />)}
            <text x={x} y={y} dy=".35em" textAnchor="middle">{LETTERS[i]}</text>
          </g>
        );
      })}
      <circle cx="150" cy="150" r="54" fill="#fff" />
      <path d="M150 104c4 12 17 17 17 32a17 17 0 0 1-34 0c0-7 4-11 7-15 1 4 3 6 5 7 1-9 1-16 5-24z" fill={streak ? "#ff5d3a" : "#c9d6c6"} />
      <path d="M150 128c2 5 7 7 7 13a7 7 0 0 1-14 0c0-5 5-7 7-13z" fill={streak ? "#ffd84d" : "#fff"} />
      <text x="150" y="183" textAnchor="middle" className="wheel-n">{streak}</text>
    </svg>
  );
}
