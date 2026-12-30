import type { Db } from "@/adapters/db";
import { json } from "@/adapters/db";
import { addDays } from "@/lib/time";
import type { Exercise } from "@/lib/lesson";

export type ErrorRow = { id: number; exercise: Exercise; exercise_id: string; stage: number; error_date: string; due_date: string };

/** Étapes : 0 → J+1, 1 → J+3, 2 → J+7 après l'erreur, puis acquis. */
const STEPS = [1, 3, 7];

/** Nouvelle erreur, ou rechute : on repart de J+1. */
export async function recordError(db: Db, ex: Exercise, today: string) {
  await db.q(
    `insert into errors (exercise_id, exercise, stage, error_date, due_date)
     values ($1, $2::text::jsonb, 0, $3::text::date, $4::text::date)
     on conflict (exercise_id) do update set stage = 0, error_date = excluded.error_date, due_date = excluded.due_date,
       wrong_count = errors.wrong_count + 1, status = 'active' where errors.status <> 'reported'`,
    [ex.id, json(ex), today, addDays(today, STEPS[0]!)]);
}

/** Bonne réponse à une erreur reprise : étape suivante. */
export async function advanceError(db: Db, id: number, today: string) {
  const [e] = await db.q<ErrorRow>("select * from errors where id = $1", [id]);
  if (!e) return;
  const stage = e.stage + 1;
  if (stage >= STEPS.length) {
    await db.q("update errors set stage = $2, status = 'resolved' where id = $1", [id, stage]);
    return;
  }
  // Si une reprise a eu du retard, on garde au moins l'écart prévu entre deux étapes.
  const planned = addDays(e.error_date, STEPS[stage]!);
  const minimum = addDays(today, STEPS[stage]! - STEPS[stage - 1]!);
  await db.q("update errors set stage = $2, due_date = $3::text::date where id = $1", [id, stage, planned > minimum ? planned : minimum]);
}

/** 3 erreurs récentes maximum (la veille d'abord), puis 2 retours J+3 / J+7. */
export async function pickWarmup(db: Db, today: string): Promise<ErrorRow[]> {
  const fresh = await db.q<ErrorRow>(
    "select * from errors where status = 'active' and stage = 0 and due_date <= $1::text::date order by due_date desc, wrong_count desc, id limit 3", [today]);
  const back = await db.q<ErrorRow>(
    "select * from errors where status = 'active' and stage > 0 and due_date <= $1::text::date order by due_date, id limit 2", [today]);
  return [...fresh, ...back];
}
