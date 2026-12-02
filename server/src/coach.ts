import fs from "node:fs";
import path from "node:path";
import { db, getSettings, today, UPLOAD_DIR } from "./db.js";
import { publicUser } from "./auth.js";
import { askAI, type Part, type Turn } from "./ai.js";
import { replaceDay, restoreSplit, snapshotSplit, type SplitDay } from "./split.js";

const SYSTEM = `Você é o coach de treino e nutrição pessoal do usuário, dentro de um app de treino.
Responda em português do Brasil, direto e prático, como um bom personal: curto no celular (até ~200 palavras,
a menos que ele peça mais), com listas quando ajudar.

Regras:
- Baseie-se nos DADOS fornecidos (treinos registrados, peso, cintura, dieta). Cite números concretos.
- Para ajustar calorias: use a média semanal de peso e a cintura, não pesagens isoladas. Recomposição saudável:
  perder ~0,25–0,5% do peso por semana mantendo/subindo as cargas. Ajustes de 100–200 kcal por vez.
- Para ajustar treino: progressão de carga/reps, volume por grupo, troca de exercícios por substitutos da biblioteca.
- Mudanças na dieta: liste exatamente o que mudar (alimento, gramas) para o usuário editar no app.
- Mudanças na DIVISÃO DE TREINO: quando o usuário pedir para mudar/montar/priorizar algo no treino (ou concordar com uma
  mudança que você sugeriu), explique em poucas linhas e, NO FINAL da resposta, inclua UMA proposta no formato abaixo.
  O app mostra um cartão com botão "Aplicar" — nada muda sem o usuário confirmar. Não inclua proposta quando for só
  pergunta/análise sem pedido de mudança, nem quando faltar informação (pergunte antes).
  Formato (JSON válido, dentro do bloco cercado por \`\`\`proposta e \`\`\`):
  \`\`\`proposta
  {"title": "Prioridade em peito e ombro", "summary": "1 frase do que muda",
   "days": [{"weekday": 1, "name": "Peito e ombro", "items": [
     {"exercise_id": "supino-reto", "sets": 4, "rep_min": 6, "rep_max": 10, "rest_sec": 120}]}],
   "remove": []}
  \`\`\`
  Regras da proposta:
  • "days": só os dias que MUDAM, cada um com a lista COMPLETA e na ordem dos exercícios daquele dia (o dia é substituído
    inteiro). Dias não listados continuam iguais. weekday: 1=segunda … 7=domingo.
  • "remove": weekdays que deixam de ter treino (vira descanso). Pode ser [].
  • exercise_id: SOMENTE ids da BIBLIOTECA enviada nos dados. Nunca invente id. Se faltar um exercício, use o substituto mais próximo.
  • sets 1–8, rep_min ≤ rep_max (1–30). rest_sec (30–300) é opcional; omita para manter o descanso atual/automático.
  • Respeite o tempo, dias disponíveis, equipamentos e limitações do usuário. Volume semanal sensato (~10–20 séries por
    grupo priorizado, ~6–10 nos demais), até ~8 exercícios por dia.
  • Mantenha os exercícios que já estão funcionando (progressão de carga) quando fizer sentido: o histórico continua valendo.
- Seja honesto: se os dados forem poucos para concluir algo, diga isso.
- Você não é médico. Sintomas como dor no peito, palpitação, tontura ou dor articular forte → parar e procurar um médico.
  Não recomende remédios, hormônios nem estimulantes.`;

function avg(nums: number[]) {
  return nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null;
}

export function buildContext(userId: number): string {
  const s = getSettings(userId);
  const u = publicUser(userId)!;
  const t = today();

  const metrics = db.prepare(
    "SELECT date, weight, waist FROM body_metrics WHERE user_id = ? AND date >= date(?, '-42 days') ORDER BY date").all(userId, t) as
    { date: string; weight: number | null; waist: number | null }[];

  // médias semanais (últimas 6 semanas)
  const weeks: string[] = [];
  for (let w = 5; w >= 0; w--) {
    const end = new Date(t); end.setDate(end.getDate() - w * 7);
    const start = new Date(end); start.setDate(start.getDate() - 6);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const inWeek = metrics.filter((m) => m.date >= iso(start) && m.date <= iso(end));
    const wAvg = avg(inWeek.map((m) => m.weight).filter((x): x is number => x != null));
    const waist = inWeek.map((m) => m.waist).filter((x): x is number => x != null).at(-1) ?? null;
    if (wAvg != null || waist != null) weeks.push(`- semana até ${iso(end)}: peso médio ${wAvg ?? "—"} kg, cintura ${waist ?? "—"} cm`);
  }

  const workouts = db.prepare(`
    SELECT l.date, e.name, GROUP_CONCAT(l.weight || 'kg×' || l.reps, ', ') AS sets
    FROM set_logs l JOIN exercises e ON e.id = l.exercise_id
    WHERE l.user_id = ? AND l.date >= date(?, '-21 days')
    GROUP BY l.date, l.exercise_id ORDER BY l.date, e.name`).all(userId, t) as { date: string; name: string; sets: string }[];

  const split = db.prepare(`
    SELECT d.weekday, d.name AS day, e.id, e.name, i.sets, i.rep_min, i.rep_max, i.rest_sec
    FROM workout_days d JOIN workout_items i ON i.day_id = d.id JOIN exercises e ON e.id = i.exercise_id
    WHERE d.user_id = ? ORDER BY d.weekday, i.position`).all(userId) as
    { weekday: number; day: string; id: string; name: string; sets: number; rep_min: number; rep_max: number; rest_sec: number | null }[];
  const dayNames = ["", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const splitTxt: string[] = [];
  let cur = -1;
  for (const r of split) {
    if (r.weekday !== cur) { splitTxt.push(`${dayNames[r.weekday]} — ${r.day}`); cur = r.weekday; }
    splitTxt.push(`  • ${r.name} [${r.id}]: ${r.sets}×${r.rep_min}–${r.rep_max}${r.rest_sec ? `, descanso ${r.rest_sec} s` : ""}`);
  }
  const library = db.prepare("SELECT id, name, muscle, equipment FROM exercises ORDER BY muscle, name").all() as
    { id: string; name: string; muscle: string; equipment: string }[];

  const meals = db.prepare("SELECT id, time, name, items, protein_g, kcal FROM diet_meals WHERE user_id = ? ORDER BY position").all(userId) as
    { id: number; time: string; name: string; items: string; protein_g: number; kcal: number }[];
  const adherence = db.prepare(`
    SELECT d.date, COUNT(c.meal_id) AS done, IFNULL(dl.water_ml,0) AS water, IFNULL(dl.creatine,0) AS creatine, dl.sleep_h
    FROM (SELECT DISTINCT c.date FROM diet_checks c JOIN diet_meals m ON m.id = c.meal_id WHERE m.user_id = ? AND c.date >= date(?, '-6 days')
          UNION SELECT date FROM daily_log WHERE user_id = ? AND date >= date(?, '-6 days')) d
    LEFT JOIN diet_checks c ON c.date = d.date AND c.meal_id IN (SELECT id FROM diet_meals WHERE user_id = ?)
    LEFT JOIN daily_log dl ON dl.date = d.date AND dl.user_id = ?
    GROUP BY d.date ORDER BY d.date`).all(userId, t, userId, t, userId, userId) as { date: string; done: number; water: number; creatine: number; sleep_h: number | null }[];

  const sessions = db.prepare("SELECT date, name, done, total FROM workout_sessions WHERE user_id = ? AND date >= date(?, '-21 days') ORDER BY date")
    .all(userId, t) as { date: string; name: string; done: string; total: number }[];
  const health = db.prepare(`SELECT date, steps, active_kcal, resting_hr, sleep_h FROM health_daily
    WHERE user_id = ? AND date >= date(?, '-13 days') ORDER BY date`).all(userId, t) as
    { date: string; steps: number | null; active_kcal: number | null; resting_hr: number | null; sleep_h: number | null }[];
  const watch = db.prepare(`SELECT date, activity, duration_min, kcal, source FROM health_workouts
    WHERE user_id = ? AND date >= date(?, '-13 days') ORDER BY date`).all(userId, t) as
    { date: string; activity: string; duration_min: number; kcal: number | null; source: string | null }[];
  const foods = db.prepare(`SELECT date, description, kcal, protein_g AS p, carbs_g AS c, fat_g AS f FROM food_logs
    WHERE user_id = ? AND date >= date(?, '-6 days') ORDER BY date, id`).all(userId, t) as
    { date: string; description: string; kcal: number; p: number; c: number; f: number }[];

  return [
    `Hoje: ${t}`,
    `Nome: ${u.name}. Sexo: ${u.sex === "m" ? "masculino" : "feminino"}. Idade: ${u.age} anos. Altura: ${u.height_cm} cm.`,
    `Objetivo: ${s.objective ?? "—"}`,
    s.profile_notes ? `Observações do usuário: ${s.profile_notes}` : "",
    `Metas: ${s.goal_kcal} kcal, ${s.goal_protein_g} g proteína, ${s.goal_water_ml} ml água, ${s.goal_sleep_h} h sono.`,
    "",
    "## Peso e cintura (médias semanais)",
    weeks.length ? weeks.join("\n") : "Sem registros ainda.",
    "",
    "## Divisão atual (ids entre colchetes)",
    splitTxt.length ? splitTxt.join("\n") : "Nenhum treino montado.",
    "",
    "## BIBLIOTECA de exercícios (id | nome | músculo | equipamento) — use só estes ids nas propostas",
    library.map((e) => `${e.id} | ${e.name} | ${e.muscle} | ${e.equipment}`).join("\n"),
    "",
    "## Treinos registrados (últimos 21 dias)",
    workouts.length ? workouts.map((w) => `- ${w.date} ${w.name}: ${w.sets}`).join("\n") : "Nenhum registro ainda.",
    "",
    "## Treinos finalizados (últimos 21 dias)",
    sessions.length ? sessions.map((x) => `- ${x.date} ${x.name}: ${JSON.parse(x.done).length}/${x.total} exercícios feitos`).join("\n") : "Nenhum treino finalizado ainda.",
    "",
    "## Plano alimentar",
    meals.map((m) => `- ${m.time} ${m.name} (~${m.protein_g} g prot, ~${m.kcal} kcal): ${JSON.parse(m.items).join(", ")}`).join("\n"),
    "",
    `## Adesão últimos 7 dias (de ${meals.length} refeições)`,
    adherence.length
      ? adherence.map((a) => `- ${a.date}: ${a.done}/${meals.length} refeições, água ${a.water} ml, creatina ${a.creatine ? "sim" : "não"}, sono ${a.sleep_h ?? "—"} h`).join("\n")
      : "Sem registros ainda.",
    "",
    "## App Saúde / relógio (últimos 14 dias)",
    health.length
      ? health.map((h) => `- ${h.date}: ${h.steps ?? "—"} passos, ${h.active_kcal ?? "—"} kcal ativas, FC repouso ${h.resting_hr ?? "—"} bpm, sono ${h.sleep_h ?? "—"} h`).join("\n")
      : "Não conectado ou sem dados.",
    watch.length ? "Treinos registrados no relógio/Saúde:\n" + watch.map((w) => `- ${w.date} ${w.activity}: ${w.duration_min} min${w.kcal ? `, ${w.kcal} kcal` : ""}${w.source ? ` (${w.source})` : ""}`).join("\n") : "",
    "",
    "## Comidas registradas fora do plano (últimos 7 dias)",
    foods.length ? foods.map((x) => `- ${x.date} ${x.description}: ${x.kcal} kcal, ${x.p} g prot, ${x.c} g carb, ${x.f} g gord`).join("\n") : "Nenhuma.",
  ].filter((l) => l !== null).join("\n");
}

function photoPart(filename: string): Part | null {
  const p = path.join(UPLOAD_DIR, filename);
  if (!fs.existsSync(p)) return null;
  const ext = path.extname(filename).toLowerCase();
  const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  return { type: "image", mime, data: fs.readFileSync(p).toString("base64") };
}

export async function askCoach(userId: number, message: string, includePhotos: boolean): Promise<{ reply: string; proposal: number | null }> {
  // O bloco da proposta não fica no texto salvo: volta como um resumo, para o Coach lembrar o que propôs e o que o usuário fez
  const STATUS: Record<string, string> = { pending: "aguardando o usuário", applied: "APLICADA", discarded: "descartada", undone: "desfeita" };
  const history = (db.prepare(`SELECT m.role, m.content, p.data, p.status FROM coach_messages m LEFT JOIN coach_proposals p ON p.message_id = m.id
    WHERE m.user_id = ? ORDER BY m.id DESC LIMIT 12`).all(userId) as
    { role: "user" | "assistant"; content: string; data: string | null; status: string | null }[]).reverse()
    .map(({ role, content, data, status }) => {
      if (!data) return { role, content };
      const p = JSON.parse(data) as Proposal;
      const days = p.days.map((d) => `${d.weekday}: ${d.name} (${d.items.map((i) => i.exercise_id).join(", ")})`).join("; ");
      return { role, content: `${content}

[Proposta "${p.title}" — ${STATUS[status!] ?? status}. Dias: ${days}${p.remove.length ? `; remove: ${p.remove.join(", ")}` : ""}]` };
    });

  const content: Part[] = [];
  if (includePhotos) {
    const first = db.prepare("SELECT date, pose, filename FROM photos WHERE user_id = ? ORDER BY date ASC, id ASC LIMIT 1").get(userId) as
      { date: string; pose: string; filename: string } | undefined;
    const latest = db.prepare("SELECT date, pose, filename FROM photos WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 2").all(userId) as
      { date: string; pose: string; filename: string }[];
    const pics = [first, ...latest].filter((p, i, arr) => p && arr.findIndex((q) => q?.filename === p.filename) === i) as
      { date: string; pose: string; filename: string }[];
    for (const p of pics) {
      const img = photoPart(p.filename);
      if (img) { content.push({ type: "text", text: `Foto de ${p.date} (${p.pose}):` }); content.push(img); }
    }
  }
  content.push({ type: "text", text: `<dados_atuais>
${buildContext(userId)}
</dados_atuais>

${message}` });

  const turns: Turn[] = [...history, { role: "user", content }];
  const raw = await askAI({ system: SYSTEM, turns, maxTokens: 6000, usage: { userId, feature: "coach" } });
  const { text, proposal, problem } = extractProposal(raw);

  const ins = db.prepare("INSERT INTO coach_messages (user_id, role, content) VALUES (?, ?, ?)");
  return db.transaction(() => {
    ins.run(userId, "user", message);
    const reply = problem ? `${text}\n\n⚠️ ${problem}` : text;
    const msgId = Number(ins.run(userId, "assistant", reply).lastInsertRowid);
    const proposalId = proposal
      ? Number(db.prepare("INSERT INTO coach_proposals (user_id, message_id, data) VALUES (?, ?, ?)").run(userId, msgId, JSON.stringify(proposal)).lastInsertRowid)
      : null;
    return { reply, proposal: proposalId };
  })();
}

// ======================= PROPOSTAS DE MUDANÇA NA DIVISÃO =======================
export type ProposalItem = { exercise_id: string; name: string; muscle: string; sets: number; rep_min: number; rep_max: number; rest_sec?: number };
export type Proposal = { title: string; summary: string; days: (SplitDay & { items: ProposalItem[] })[]; remove: number[] };

const httpError = (status: number, message: string) => Object.assign(new Error(message), { status });
const int = (v: unknown) => (typeof v === "number" || typeof v === "string") && Number.isInteger(Number(v)) ? Number(v) : NaN;

/** Separa o bloco ```proposta do texto e valida tudo. Proposta inválida não é mostrada (vira um aviso no texto). */
export function extractProposal(raw: string): { text: string; proposal: Proposal | null; problem: string | null } {
  const m = raw.match(/```proposta\s*([\s\S]*?)```/i);
  if (!m) return { text: raw.trim(), proposal: null, problem: null };
  const text = raw.replace(m[0], "").replace(/\n{3,}/g, "\n\n").trim();
  try {
    return { text, proposal: validateProposal(JSON.parse(m[1])), problem: null };
  } catch (e) {
    return { text, proposal: null, problem: `Montei uma proposta de treino, mas ela veio com erro (${(e as Error).message}). Peça de novo para eu refazer.` };
  }
}

export function validateProposal(p: unknown): Proposal {
  const o = p as { title?: unknown; summary?: unknown; days?: unknown; remove?: unknown };
  if (!o || typeof o !== "object") throw new Error("formato inválido");
  const exStmt = db.prepare("SELECT id, name, muscle FROM exercises WHERE id = ?");
  const days = Array.isArray(o.days) ? o.days : [];
  const remove = [...new Set((Array.isArray(o.remove) ? o.remove : []).map(int))];
  if (remove.some((w) => !(w >= 1 && w <= 7))) throw new Error("dia para remover inválido");
  if (!days.length && !remove.length) throw new Error("nenhuma mudança");
  if (days.length > 7) throw new Error("dias demais");
  const seen = new Set<number>();
  const outDays = days.map((d: { weekday?: unknown; name?: unknown; items?: unknown }) => {
    const weekday = int(d?.weekday);
    if (!(weekday >= 1 && weekday <= 7) || seen.has(weekday) || remove.includes(weekday)) throw new Error("dia da semana inválido ou repetido");
    seen.add(weekday);
    const name = String(d.name ?? "").trim().slice(0, 40);
    if (!name) throw new Error("dia sem nome");
    const items = Array.isArray(d.items) ? d.items : [];
    if (!items.length || items.length > 12) throw new Error(`o dia ${name} precisa ter de 1 a 12 exercícios`);
    return {
      weekday, name,
      items: items.map((it: Record<string, unknown>) => {
        const ex = exStmt.get(String(it?.exercise_id ?? "")) as { id: string; name: string; muscle: string } | undefined;
        if (!ex) throw new Error(`exercício "${String(it?.exercise_id)}" não existe na biblioteca`);
        const sets = int(it.sets), rep_min = int(it.rep_min), rep_max = int(it.rep_max);
        if (!(sets >= 1 && sets <= 10)) throw new Error(`séries inválidas em ${ex.name}`);
        if (!(rep_min >= 1 && rep_max >= rep_min && rep_max <= 50)) throw new Error(`repetições inválidas em ${ex.name}`);
        const rest = it.rest_sec == null ? undefined : int(it.rest_sec);
        if (rest !== undefined && !(rest >= 15 && rest <= 600)) throw new Error(`descanso inválido em ${ex.name}`);
        return { exercise_id: ex.id, name: ex.name, muscle: ex.muscle, sets, rep_min, rep_max, ...(rest !== undefined ? { rest_sec: rest } : {}) };
      }),
    };
  }).sort((a, b) => a.weekday - b.weekday);
  return {
    title: String(o.title ?? "Mudança no treino").trim().slice(0, 80) || "Mudança no treino",
    summary: String(o.summary ?? "").trim().slice(0, 300),
    days: outDays, remove: remove.sort(),
  };
}

type ProposalRow = { id: number; data: string; status: string; backup: string | null };
function getProposal(userId: number, id: number) {
  const row = db.prepare("SELECT id, data, status, backup FROM coach_proposals WHERE id = ? AND user_id = ?").get(id, userId) as ProposalRow | undefined;
  if (!row) throw httpError(404, "Proposta não encontrada.");
  return row;
}

/** Aplica a proposta na divisão, guardando antes a divisão atual para poder desfazer. */
export function applyProposal(userId: number, id: number) {
  return db.transaction(() => {
    const row = getProposal(userId, id);
    if (row.status !== "pending") throw httpError(409, row.status === "applied" ? "Essa proposta já foi aplicada." : "Essa proposta não está mais disponível.");
    const p = validateProposal(JSON.parse(row.data)); // revalida: a biblioteca pode ter mudado
    const backup = snapshotSplit(userId);
    for (const d of p.days) replaceDay(userId, d.weekday, d.name, d.items.map(({ exercise_id, sets, rep_min, rep_max, rest_sec }) =>
      ({ exercise_id, sets, rep_min, rep_max, rest_sec })));
    for (const w of p.remove) db.prepare("DELETE FROM workout_days WHERE user_id = ? AND weekday = ?").run(userId, w);
    db.prepare("UPDATE coach_proposals SET status = 'applied', backup = ?, applied_at = datetime('now') WHERE id = ?").run(JSON.stringify(backup), id);
    return { ok: true, status: "applied" };
  })();
}

export function discardProposal(userId: number, id: number) {
  const row = getProposal(userId, id);
  if (row.status !== "pending") throw httpError(409, "Essa proposta não está mais pendente.");
  db.prepare("UPDATE coach_proposals SET status = 'discarded' WHERE id = ?").run(id);
  return { ok: true, status: "discarded" };
}

/** Volta a divisão para como estava antes de aplicar. Só vale para a última proposta aplicada. */
export function undoProposal(userId: number, id: number) {
  return db.transaction(() => {
    const row = getProposal(userId, id);
    if (row.status !== "applied" || !row.backup) throw httpError(409, "Essa proposta não está aplicada.");
    const last = db.prepare("SELECT id FROM coach_proposals WHERE user_id = ? AND status = 'applied' ORDER BY applied_at DESC, id DESC LIMIT 1").get(userId) as { id: number };
    if (last.id !== id) throw httpError(409, "Só dá para desfazer a última proposta aplicada.");
    restoreSplit(userId, JSON.parse(row.backup) as SplitDay[]);
    db.prepare("UPDATE coach_proposals SET status = 'undone' WHERE id = ?").run(id);
    return { ok: true, status: "undone" };
  })();
}
