// Relatório semanal com IA: junta treino (volume por grupo, recordes), peso/cintura, dieta e sono da semana.
import { db, today } from "./db.js";
import { buildContext } from "./coach.js";
import { askAI } from "./ai.js";

const SYSTEM = `Você é o coach do usuário e escreve o RELATÓRIO DA SEMANA dele, em português do Brasil, para ler no celular.
Use só os DADOS fornecidos e cite números concretos (séries, cargas, kg, cm, kcal, horas). Tom de personal: direto, motivador e honesto.
Se faltarem dados de algo (ex.: não pesou), diga em uma linha e siga.

Formato (markdown simples, até ~250 palavras):
**Nota da semana: X/10** — uma frase explicando.
**Treino** — frequência (feitos × previstos), volume por grupo muscular comparado à semana anterior e às faixas de 10–20 séries/semana, recordes.
**Corpo** — tendência de peso (média semanal) e cintura.
**Dieta e recuperação** — adesão, proteína, água, sono.
**3 prioridades para a próxima semana** — lista numerada, ações concretas.
Você não é médico: nada de remédios, hormônios ou diagnósticos.`;

/** Segunda-feira da semana de uma data (AAAA-MM-DD). */
export function mondayOf(date: string) {
  const d = new Date(date + "T12:00:00Z");
  const dow = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
  return d.toISOString().slice(0, 10);
}
const shift = (date: string, days: number) => {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Séries por grupo muscular entre duas datas (inclusive). */
export function volumeByMuscle(userId: number, from: string, to: string) {
  return db.prepare(`
    SELECT e.muscle AS muscle, COUNT(*) AS sets, ROUND(SUM(l.weight * l.reps)) AS tonnage
    FROM set_logs l JOIN exercises e ON e.id = l.exercise_id
    WHERE l.user_id = ? AND l.date BETWEEN ? AND ? GROUP BY e.muscle ORDER BY sets DESC`).all(userId, from, to) as
    { muscle: string; sets: number; tonnage: number }[];
}

export async function weeklyReport(userId: number) {
  const week = mondayOf(today());
  const end = shift(week, 6);
  const prevWeek = shift(week, -7);
  const cur = volumeByMuscle(userId, week, end);
  const prev = volumeByMuscle(userId, prevWeek, shift(week, -1));
  const planned = (db.prepare("SELECT COUNT(*) AS n FROM workout_days WHERE user_id = ?").get(userId) as { n: number }).n;
  const trained = (db.prepare(`SELECT COUNT(*) AS n FROM (SELECT date FROM set_logs WHERE user_id = ? AND date BETWEEN ? AND ?
    UNION SELECT date FROM workout_sessions WHERE user_id = ? AND date BETWEEN ? AND ?)`).get(userId, week, end, userId, week, end) as { n: number }).n;

  const prs = db.prepare(`
    SELECT e.name, MAX(l.weight) AS w FROM set_logs l JOIN exercises e ON e.id = l.exercise_id
    WHERE l.user_id = ? AND l.date BETWEEN ? AND ? GROUP BY l.exercise_id
    HAVING MAX(l.weight) > IFNULL((SELECT MAX(weight) FROM set_logs p WHERE p.user_id = l.user_id AND p.exercise_id = l.exercise_id AND p.date < ?), 1e9)`)
    .all(userId, week, end, week) as { name: string; w: number }[];

  const fmt = (list: { muscle: string; sets: number }[]) => list.length ? list.map((v) => `${v.muscle}: ${v.sets} séries`).join("; ") : "nenhuma série registrada";
  const summary = [
    `# SEMANA ANALISADA: ${week} a ${end} (hoje é ${today()})`,
    `Treinos feitos: ${trained} de ${planned} previstos na divisão.`,
    `Volume desta semana por grupo: ${fmt(cur)}.`,
    `Volume da semana anterior: ${fmt(prev)}.`,
    `Recordes de carga nesta semana: ${prs.length ? prs.map((p) => `${p.name} ${p.w} kg`).join(", ") : "nenhum"}.`,
  ].join("\n");

  const content = await askAI({
    system: SYSTEM,
    turns: [{ role: "user", content: `${summary}\n\n# DADOS DO USUÁRIO\n${buildContext(userId)}` }],
    maxTokens: 4000, reasoning: "low", usage: { userId, feature: "relatorio" },
  });
  db.prepare("DELETE FROM weekly_reports WHERE user_id = ? AND week = ?").run(userId, week);
  const id = Number(db.prepare("INSERT INTO weekly_reports (user_id, week, content) VALUES (?, ?, ?)").run(userId, week, content).lastInsertRowid);
  return { id, week, content, created_at: new Date().toISOString() };
}
