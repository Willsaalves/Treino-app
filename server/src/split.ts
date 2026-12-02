// Divisão de treino: gravar um dia, tirar uma "foto" da divisão inteira e restaurar.
// Usado pelo editor (PUT /api/days) e pelas propostas do Coach (aplicar / desfazer).
import { db } from "./db.js";

export type SplitItem = { exercise_id: string; sets: number; rep_min: number; rep_max: number; notes?: string | null; rest_sec?: number | null };
export type SplitDay = { weekday: number; name: string; items: SplitItem[] };

/** Cria/substitui o treino de um dia. Observações e descanso não informados são mantidos do mesmo exercício. */
export function replaceDay(userId: number, weekday: number, name: string, items: SplitItem[]) {
  const existing = db.prepare("SELECT id FROM workout_days WHERE user_id = ? AND weekday = ?").get(userId, weekday) as { id: number } | undefined;
  const dayId = existing
    ? (db.prepare("UPDATE workout_days SET name = ? WHERE id = ?").run(name, existing.id), existing.id)
    : Number(db.prepare("INSERT INTO workout_days (user_id, weekday, name) VALUES (?, ?, ?)").run(userId, weekday, name).lastInsertRowid);
  const keep = new Map((db.prepare("SELECT exercise_id, notes, rest_sec FROM workout_items WHERE day_id = ?").all(dayId) as
    { exercise_id: string; notes: string | null; rest_sec: number | null }[]).map((r) => [r.exercise_id, r]));
  db.prepare("DELETE FROM workout_items WHERE day_id = ?").run(dayId);
  const ins = db.prepare("INSERT INTO workout_items (day_id, exercise_id, sets, rep_min, rep_max, position, notes, rest_sec) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  items.forEach((it, i) => ins.run(dayId, it.exercise_id, it.sets, it.rep_min, it.rep_max, i,
    it.notes ?? keep.get(it.exercise_id)?.notes ?? null, it.rest_sec ?? keep.get(it.exercise_id)?.rest_sec ?? null));
}

/** A divisão inteira, do jeito que está agora (para guardar antes de mudar). */
export function snapshotSplit(userId: number): SplitDay[] {
  const days = db.prepare("SELECT id, weekday, name FROM workout_days WHERE user_id = ? ORDER BY weekday").all(userId) as
    { id: number; weekday: number; name: string }[];
  const items = db.prepare("SELECT exercise_id, sets, rep_min, rep_max, notes, rest_sec FROM workout_items WHERE day_id = ? ORDER BY position");
  return days.map((d) => ({ weekday: d.weekday, name: d.name, items: items.all(d.id) as SplitItem[] }));
}

/** Volta a divisão exatamente para uma foto anterior (dias que não existiam são apagados). */
export function restoreSplit(userId: number, snap: SplitDay[]) {
  db.prepare("DELETE FROM workout_days WHERE user_id = ?").run(userId);
  for (const d of snap) replaceDay(userId, d.weekday, d.name, d.items); // dias apagados antes: nada é herdado
}
