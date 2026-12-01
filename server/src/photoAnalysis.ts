// Análise semanal das fotos de evolução com IA (compara o check-in atual com um anterior).
import fs from "node:fs";
import path from "node:path";
import { db, UPLOAD_DIR } from "./db.js";
import { buildContext } from "./coach.js";
import { askAI, type Part } from "./ai.js";

const SYSTEM = `Você é um personal trainer e nutricionista esportivo analisando fotos de evolução do físico do próprio usuário,
que pediu essa análise dentro do app de treino dele. Responda em português do Brasil.

Como analisar:
- Compare as fotos ATUAIS com as ANTERIORES (mesma pose). Descreva só o que dá para ver: definição, volume muscular,
  proporções entre grupos (ombros × cintura, peito, costas, braços, pernas), postura.
- Cruze com os DADOS (peso médio semanal, cintura, treinos, dieta). Se a foto e os números contam histórias diferentes, diga.
- Diferenças de luz, ângulo, distância, roupa ou horário mudam muito a foto: se houver, avise e não tire conclusão forte.
- Não chute percentual de gordura exato. Não comente aparência fora do contexto de treino. Tom respeitoso e motivador, mas honesto.
- Você não é médico: nada de remédios, hormônios ou diagnósticos.

Formato (markdown simples, curto para ler no celular, até ~300 palavras):
**Resumo** — 1 ou 2 frases.
**O que melhorou** — lista.
**Pontos para focar** — lista dos grupos/aspectos que mais vão melhorar o físico agora.
**Ajustes sugeridos** — treino (exercício, séries/reps a mudar na divisão atual) e dieta (kcal/proteína), concretos.
**Próximas fotos** — 1 ou 2 dicas para as fotos ficarem comparáveis.`;

type PhotoRow = { id: number; date: string; pose: string; filename: string };
const MAX_IMAGE = 4.5 * 1024 * 1024;
const MIME: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

/** Fotos do check-in mais recente (até 7 dias antes da última foto) e de um check-in anterior para comparar (~3+ semanas antes). */
export function pickPhotos(userId: number) {
  const all = db.prepare("SELECT id, date, pose, filename FROM photos WHERE user_id = ? ORDER BY date DESC, id DESC").all(userId) as PhotoRow[];
  if (!all.length) return { current: [], previous: [] };
  const lastDate = all[0].date;
  const weekStart = shift(lastDate, -6);
  const current: PhotoRow[] = [];
  const previous: PhotoRow[] = [];
  for (const pose of ["frente", "lado", "costas"]) {
    const ofPose = all.filter((p) => p.pose === pose);
    const cur = ofPose.find((p) => p.date >= weekStart);
    if (!cur) continue;
    current.push(cur);
    // Preferência: a foto mais recente com pelo menos 21 dias de diferença; senão, a mais antiga disponível
    const older = ofPose.filter((p) => p.date < weekStart);
    const prev = older.find((p) => p.date <= shift(cur.date, -21)) ?? older.at(-1);
    if (prev) previous.push(prev);
  }
  return { current, previous };
}

function shift(date: string, days: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function imagePart(p: PhotoRow): Part | null {
  const file = path.join(UPLOAD_DIR, p.filename);
  const mime = MIME[path.extname(p.filename).toLowerCase()];
  if (!mime || !fs.existsSync(file) || fs.statSync(file).size > MAX_IMAGE) return null;
  return { type: "image", mime, data: fs.readFileSync(file).toString("base64") };
}

export async function analyzePhotos(userId: number) {
  const { current, previous } = pickPhotos(userId);
  if (!current.length) throw Object.assign(new Error("Tire as fotos da semana (frente, lado e costas) antes de pedir a análise."), { status: 400 });

  const parts: Part[] = [];
  const used: number[] = [];
  const add = (label: string, list: PhotoRow[]) => {
    for (const p of list) {
      const img = imagePart(p);
      if (!img) continue;
      parts.push({ type: "text", text: `${label} — ${p.pose}, ${p.date}:` }, img);
      used.push(p.id);
    }
  };
  add("FOTO ATUAL", current);
  add("FOTO ANTERIOR", previous);
  if (!used.length) throw new Error("Não consegui ler as fotos (arquivo grande demais ou formato não suportado).");

  const note = previous.length
    ? `Compare as fotos atuais (${current[0].date}) com as anteriores.`
    : "Ainda não há fotos anteriores para comparar: faça uma avaliação inicial (linha de base) e diga o que acompanhar nas próximas semanas.";
  parts.push({ type: "text", text: `${note}\n\n# DADOS DO USUÁRIO\n${buildContext(userId)}` });

  const content = await askAI({ system: SYSTEM, turns: [{ role: "user", content: parts }], maxTokens: 6000, reasoning: "low", usage: { userId, feature: "fotos" } });
  const date = current[0].date;
  const id = db.prepare("INSERT INTO photo_analyses (user_id, date, photo_ids, content) VALUES (?, ?, ?, ?)")
    .run(userId, date, JSON.stringify(used), content).lastInsertRowid;
  return { id: Number(id), date, content, compared: previous.map((p) => p.date)[0] ?? null };
}
