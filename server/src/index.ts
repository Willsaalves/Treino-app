import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { DATA_DIR, db, getSettings, setSettings, today, UPLOAD_DIR } from "./db.js";
import { suggest } from "./progression.js";
import { askCoach, applyProposal, undoProposal, discardProposal } from "./coach.js";
import { replaceDay } from "./split.js";
import { analyzePhotos } from "./photoAnalysis.js";
import { backupStatus, runBackup, scheduleBackups } from "./backup.js";
import { weeklyReport } from "./weeklyReport.js";
import { generatePlan, normalizeAnswers, type Answers } from "./generator.js";
import { mediaFor, serveMedia } from "./media.js";
import { DEFAULT_VIDEOS, parseYouTubeId } from "./videos.js";
import { aiProvider } from "./ai.js";
import { estimateFood, sumFoods } from "./nutrition.js";
import {
  bearer, computeGoals, createSession, deleteSession, GOAL_LABEL, hashPassword, normalizeProfile, publicUser,
  requireAuth, verifyPassword,
} from "./auth.js";
import { log, LOG_FILE, requestLogger } from "./logger.js";

const app = express();
// Atrás do ngrok (que repassa pelo próprio PC): usa o IP real que vem em X-Forwarded-For
app.set("trust proxy", "loopback");

// Proteção contra tentativa e erro de senha/convite: N falhas na janela → bloqueia por um tempo
const failures = new Map<string, number[]>();
function tooMany(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const list = (failures.get(key) ?? []).filter((t) => now - t < windowMs);
  failures.set(key, list);
  return list.length >= max ? Math.ceil((windowMs - (now - list[0])) / 60000) : 0;
}
function fail(key: string) { failures.set(key, [...(failures.get(key) ?? []), Date.now()]); }
app.use(requestLogger);
app.use(cors());
// Limite alto porque as fotos chegam em base64 dentro do JSON (o fetch do Expo não envia arquivo por { uri } em FormData)
app.use(express.json({ limit: "25mb" }));

const IMAGE_EXT: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/heic": ".heic" };

/** Descobre o formato real da imagem pelos primeiros bytes. */
function sniffImage(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (b.toString("ascii", 4, 8) === "ftyp" && /^(heic|heix|mif1|msf1|heim|heis)$/.test(b.toString("ascii", 8, 12))) return "image/heic";
  return null;
}

/** Lê uma imagem enviada em base64 no JSON: { image_base64, mime }. */
function imageFromBody(body: any, maxBytes: number): { mime: string; buffer: Buffer } | string | null {
  const raw = typeof body?.image_base64 === "string" ? body.image_base64.replace(/^data:[^;]+;base64,/, "") : "";
  if (!raw) return null;
  const buffer = Buffer.from(raw, "base64");
  // O tipo informado pelo app pode estar errado (o seletor recomprime PNG em JPEG e continua dizendo "image/png"),
  // e a IA recusa imagem com tipo trocado: vale o que os bytes dizem.
  const mime = sniffImage(buffer) ?? String(body.mime || "image/jpeg").toLowerCase().replace("image/jpg", "image/jpeg");
  if (!IMAGE_EXT[mime]) return "Formato de imagem não suportado (use JPEG, PNG ou WEBP).";
  if (buffer.length < 100) return "Imagem inválida.";
  if (buffer.length > maxBytes) return `Foto grande demais (máx. ${Math.round(maxBytes / 1024 / 1024)} MB).`;
  return { mime, buffer };
}

// APP_TOKEN (opcional) vira o "código de convite": só quem tiver o código consegue criar conta.
const INVITE = process.env.APP_TOKEN?.trim();

const wrap = (fn: (req: Request, res: Response) => unknown | Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => Promise.resolve(fn(req, res)).catch(next);

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const weekdayOf = (date: string) => { const d = new Date(date + "T12:00:00"); return d.getDay() === 0 ? 7 : d.getDay(); };

// ======================= PÚBLICO =======================
app.get("/api/health", (_req, res) => res.json({ ok: true, invite: !!INVITE, today: today() }));
app.get("/media/exercises/:id/:n.jpg", wrap(serveMedia));

// ---------- Montar plano (regras, sem IA) ----------
function buildPlan(raw: unknown) {
  const answers = normalizeAnswers(raw);
  const rows = db.prepare("SELECT id, name, muscle, kind FROM exercises").all() as { id: string; name: string; muscle: string; kind: string }[];
  const plan = generatePlan(answers, new Map(rows.map((r) => [r.id, r.kind])));
  const info = new Map(rows.map((r) => [r.id, r]));
  const days = plan.days.map((d) => ({
    ...d,
    items: d.items.map((i) => {
      const e = info.get(i.exercise_id)!;
      return { ...i, name: e.name, muscle: e.muscle, images: mediaFor(e.id, e.name).images };
    }),
  }));
  return { answers, days, summary: plan.summary };
}

function applyPlan(userId: number, plan: ReturnType<typeof buildPlan>) {
  db.transaction(() => {
    db.prepare("DELETE FROM workout_days WHERE user_id = ?").run(userId);
    const insDay = db.prepare("INSERT INTO workout_days (user_id, weekday, name) VALUES (?, ?, ?)");
    const insItem = db.prepare("INSERT INTO workout_items (day_id, exercise_id, sets, rep_min, rep_max, position, notes) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const d of plan.days) {
      const dayId = insDay.run(userId, d.weekday, d.name).lastInsertRowid;
      d.items.forEach((it, i) => insItem.run(dayId, it.exercise_id, it.sets, it.rep_min, it.rep_max, i, it.notes));
    }
    setSettings(userId, { plan_answers: JSON.stringify(plan.answers), objective: GOAL_LABEL[plan.answers.goal] });
  })();
}

// A prévia não usa dados de ninguém, então funciona antes do cadastro
app.post("/api/plan/preview", (req, res) => res.json(buildPlan(req.body?.answers)));

// ======================= CONTA =======================
app.post("/api/auth/register", (req, res) => {
  const { name, email, password, invite, profile: rawProfile, answers: rawAnswers, accepted_privacy } = req.body ?? {};
  const inviteKey = `invite|${req.ip}`;
  const waitInvite = tooMany(inviteKey, 10, 60 * 60_000);
  if (waitInvite) return res.status(429).json({ error: `Muitas tentativas de código de convite. Tente de novo em ${waitInvite} min.` });
  if (INVITE && String(invite ?? "").trim() !== INVITE) { fail(inviteKey); return res.status(403).json({ error: "Código de convite inválido.", field: "invite" }); }
  if (accepted_privacy !== true)
    return res.status(400).json({ error: "Para criar a conta, aceite a Política de Privacidade.", field: "accepted_privacy" });
  if (!name || String(name).trim().length < 2) return res.status(400).json({ error: "Informe seu nome.", field: "name" });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email ?? "").trim())) return res.status(400).json({ error: "E-mail inválido.", field: "email" });
  if (String(password ?? "").length < 6) return res.status(400).json({ error: "A senha precisa ter pelo menos 6 caracteres.", field: "password" });
  const profile = normalizeProfile(rawProfile);
  if (typeof profile === "string") return res.status(400).json({ error: profile, field: "profile" });
  const exists = db.prepare("SELECT 1 FROM users WHERE email = ?").get(String(email).trim());
  if (exists) return res.status(409).json({ error: "Já existe uma conta com este e-mail.", field: "email" });

  const answers: Answers = normalizeAnswers(rawAnswers);
  const userId = db.transaction(() => {
    const id = Number(db.prepare(`INSERT INTO users (name, email, password_hash, sex, birth_year, height_cm) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(String(name).trim(), String(email).trim(), hashPassword(String(password)), profile.sex,
        new Date().getFullYear() - profile.age, profile.height_cm).lastInsertRowid);
    db.prepare("INSERT INTO body_metrics (user_id, date, weight) VALUES (?, ?, ?)").run(id, today(), profile.weight_kg);
    setSettings(id, { ...computeGoals(profile, answers), profile_notes: "", privacy_accepted: new Date().toISOString() });
    applyPlan(id, buildPlan(answers));
    return id;
  })();
  res.status(201).json({ token: createSession(userId), user: publicUser(userId) });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body ?? {};
  const mail = String(email ?? "").trim().toLowerCase();
  // Limites: 5 erros por e-mail+IP e 20 por e-mail (de qualquer lugar) em 15 min
  const k1 = `login|${mail}|${req.ip}`, k2 = `login|${mail}`;
  const wait = tooMany(k1, 5, 15 * 60_000) || tooMany(k2, 20, 15 * 60_000);
  if (wait) return res.status(429).json({ error: `Muitas tentativas erradas. Tente de novo em ${wait} min.` });
  const u = db.prepare("SELECT id, password_hash FROM users WHERE email = ?").get(mail) as
    { id: number; password_hash: string } | undefined;
  if (!u || !verifyPassword(String(password ?? ""), u.password_hash)) {
    fail(k1); fail(k2);
    log.warn(`🔐 Login errado para ${mail} (ip ${req.ip})`);
    return res.status(401).json({ error: "E-mail ou senha incorretos." });
  }
  failures.delete(k1);
  res.json({ token: createSession(u.id), user: publicUser(u.id) });
});

// Política de privacidade (pública: é o link que vai na App Store e no cadastro)
const PRIVACY_FILE = path.resolve("..", "PRIVACIDADE.md");
const readPrivacy = () => (fs.existsSync(PRIVACY_FILE) ? fs.readFileSync(PRIVACY_FILE, "utf8") : "# Política de privacidade\n\nIndisponível no momento.");
app.get("/privacidade.md", (_req, res) => res.type("text/markdown; charset=utf-8").send(readPrivacy()));
app.get("/privacidade", (_req, res) => {
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (t: string) => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const html: string[] = [];
  let list = false;
  for (const raw of readPrivacy().split(/\r?\n/)) {
    const line = raw.trim();
    const li = line.match(/^- (.*)$/);
    if (!li && list) { html.push("</ul>"); list = false; }
    if (!line) continue;
    const h = line.match(/^(#{1,3}) (.*)$/);
    if (h) html.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
    else if (li) { if (!list) { html.push("<ul>"); list = true; } html.push(`<li>${inline(li[1])}</li>`); }
    else html.push(`<p>${inline(line)}</p>`);
  }
  if (list) html.push("</ul>");
  res.type("html").send(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Política de Privacidade — Treino</title><style>body{font:16px/1.6 -apple-system,system-ui,sans-serif;max-width:720px;margin:0 auto;padding:24px;color:#1a1a1a}
h1{font-size:26px}h2{font-size:19px;margin-top:28px}li{margin:4px 0}</style></head><body>${html.join("\n")}</body></html>`);
});

// Daqui para baixo, tudo exige login
app.use(["/api", "/photos"], requireAuth);

// ---- Consentimento para a IA (dados de saúde e fotos vão para o provedor de IA) ----
function needsAiConsent(req: Request, res: Response) {
  if (getSettings(req.userId).ai_consent) return false;
  res.status(403).json({ error: "Para usar a IA, você precisa autorizar o envio dos seus dados ao provedor de IA.", field: "ai_consent" });
  return true;
}
app.post("/api/ai/consent", (req, res) => {
  if (req.body?.accept === true) setSettings(req.userId, { ai_consent: new Date().toISOString() });
  else db.prepare("DELETE FROM user_settings WHERE user_id = ? AND key = 'ai_consent'").run(req.userId);
  res.json({ ai_consent: getSettings(req.userId).ai_consent ?? null });
});

// ---- Trocar a senha: confere a atual, grava a nova e encerra as sessões dos outros aparelhos ----
app.put("/api/me/password", (req, res) => {
  const key = `password|${req.userId}`;
  const wait = tooMany(key, 5, 15 * 60_000);
  if (wait) return res.status(429).json({ error: `Muitas tentativas erradas. Tente de novo em ${wait} min.` });
  const { current, password } = req.body ?? {};
  const u = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(req.userId) as { password_hash: string } | undefined;
  if (!u || !verifyPassword(String(current ?? ""), u.password_hash)) {
    fail(key);
    return res.status(403).json({ error: "Senha atual incorreta.", field: "current" });
  }
  if (String(password ?? "").length < 6) return res.status(400).json({ error: "A nova senha precisa ter pelo menos 6 caracteres.", field: "password" });
  if (String(password) === String(current)) return res.status(400).json({ error: "A nova senha é igual à atual.", field: "password" });
  const keepToken = bearer(req);
  db.transaction(() => {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(String(password)), req.userId);
    // Mantém só a sessão deste aparelho
    db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?")
      .run(req.userId, crypto.createHash("sha256").update(keepToken ?? "").digest("hex"));
  })();
  failures.delete(key);
  log.info(`🔑 Usuário ${req.userId} trocou a senha`);
  res.json({ ok: true });
});

// ---- Excluir a conta: apaga tudo do usuário (as tabelas apagam em cascata) e as fotos do disco ----
app.delete("/api/me", (req, res) => {
  const u = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(req.userId) as { password_hash: string } | undefined;
  if (!u || !verifyPassword(String(req.body?.password ?? ""), u.password_hash))
    return res.status(403).json({ error: "Senha incorreta.", field: "password" });
  const files = db.prepare("SELECT filename FROM photos WHERE user_id = ?").all(req.userId) as { filename: string }[];
  db.prepare("DELETE FROM users WHERE id = ?").run(req.userId);
  for (const f of files) fs.rmSync(path.join(UPLOAD_DIR, f.filename), { force: true });
  log.info(`🗑️ Conta ${req.userId} excluída pelo usuário (${files.length} foto(s) apagada(s))`);
  res.json({ ok: true });
});

app.post("/api/auth/logout", (req, res) => {
  const t = bearer(req);
  if (t) deleteSession(t);
  res.json({ ok: true });
});

app.get("/api/me", (req, res) => {
  const s = getSettings(req.userId);
  const lastWeight = db.prepare("SELECT weight FROM body_metrics WHERE user_id = ? AND weight IS NOT NULL ORDER BY date DESC, id DESC LIMIT 1")
    .get(req.userId) as { weight: number } | undefined;
  res.json({ user: publicUser(req.userId), settings: s, answers: s.plan_answers ? JSON.parse(s.plan_answers) : null, weight_kg: lastWeight?.weight ?? null });
});

app.put("/api/me", (req, res) => {
  const { name, sex, age, height_cm } = req.body ?? {};
  const u = publicUser(req.userId)!;
  const p = normalizeProfile({ sex: sex ?? u.sex, age: age ?? u.age, height_cm: height_cm ?? u.height_cm, weight_kg: 70 });
  if (typeof p === "string") return res.status(400).json({ error: p });
  db.prepare("UPDATE users SET name = ?, sex = ?, birth_year = ?, height_cm = ? WHERE id = ?")
    .run(String(name ?? u.name).trim() || u.name, p.sex, new Date().getFullYear() - p.age, p.height_cm, req.userId);
  res.json({ user: publicUser(req.userId) });
});

// Recalcula as metas com o peso mais recente e o objetivo atual
app.post("/api/me/goals", (req, res) => {
  const u = publicUser(req.userId)!;
  const s = getSettings(req.userId);
  const w = db.prepare("SELECT weight FROM body_metrics WHERE user_id = ? AND weight IS NOT NULL ORDER BY date DESC, id DESC LIMIT 1")
    .get(req.userId) as { weight: number } | undefined;
  if (!w) return res.status(400).json({ error: "Registre seu peso em Evolução primeiro." });
  setSettings(req.userId, computeGoals({ sex: u.sex, age: u.age, height_cm: u.height_cm, weight_kg: w.weight },
    normalizeAnswers(s.plan_answers ? JSON.parse(s.plan_answers) : {})));
  res.json(getSettings(req.userId));
});

// ======================= EXERCÍCIOS =======================
type ExRow = { id: string; name: string; muscle: string; equipment: string; kind: string; execution: string; mistakes: string; substitutes: string; video_id: string | null };
const parseEx = (e: ExRow) => ({ ...e, substitutes: JSON.parse(e.substitutes) as string[], ...mediaFor(e.id, e.name, e.video_id) });

app.get("/api/exercises", (req, res) => {
  const q = `%${(req.query.q as string | undefined)?.trim() ?? ""}%`;
  const rows = db.prepare("SELECT * FROM exercises WHERE name LIKE ? OR muscle LIKE ? ORDER BY muscle, name").all(q, q) as ExRow[];
  res.json(rows.map(parseEx));
});

app.get("/api/exercises/:id", (req, res) => {
  const e = db.prepare("SELECT * FROM exercises WHERE id = ?").get(req.params.id) as ExRow | undefined;
  if (!e) return res.status(404).json({ error: "Exercício não encontrado" });
  const ex = parseEx(e);
  const subs = (ex.substitutes.length
    ? db.prepare(`SELECT id, name, equipment FROM exercises WHERE id IN (${ex.substitutes.map(() => "?").join(",")})`).all(...ex.substitutes)
    : []) as { id: string; name: string; equipment: string }[];
  const history = db.prepare(`
    SELECT date, MAX(weight) AS top_weight, MAX(reps) AS best_reps, COUNT(*) AS sets,
           ROUND(MAX(weight * (1 + reps / 30.0)), 1) AS e1rm
    FROM set_logs WHERE user_id = ? AND exercise_id = ? GROUP BY date ORDER BY date DESC LIMIT 20`).all(req.userId, ex.id);
  res.json({ ...ex, substitutesInfo: subs.map((s) => ({ ...s, images: mediaFor(s.id, s.name).images })), history });
});

// Troca o vídeo de um exercício (link do YouTube). Sem link = volta ao vídeo padrão.
app.put("/api/exercises/:id/video", (req, res) => {
  const ex = db.prepare("SELECT id FROM exercises WHERE id = ?").get(req.params.id);
  if (!ex) return res.status(404).json({ error: "Exercício não encontrado" });
  const raw = String(req.body?.url ?? "").trim();
  const videoId = raw ? parseYouTubeId(raw) : DEFAULT_VIDEOS[req.params.id] ?? null;
  if (raw && !videoId) return res.status(400).json({ error: "Link do YouTube inválido." });
  db.prepare("UPDATE exercises SET video_id = ? WHERE id = ?").run(videoId, req.params.id);
  res.json({ video_id: videoId });
});

app.post("/api/exercises", (req, res) => {
  const { name, muscle, equipment = "", kind = "isolation", execution = "", mistakes = "", substitutes = [] } = req.body ?? {};
  if (!name || !muscle) return res.status(400).json({ error: "name e muscle são obrigatórios" });
  const id = String(name).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    + "-" + crypto.randomBytes(2).toString("hex");
  db.prepare(`INSERT INTO exercises (id, name, muscle, equipment, kind, execution, mistakes, substitutes)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, name, muscle, equipment, kind === "compound" ? "compound" : "isolation", execution, mistakes, JSON.stringify(substitutes));
  res.status(201).json({ id });
});

// ======================= DIVISÃO / TREINO =======================
type ItemRow = { id: number; exercise_id: string; name: string; muscle: string; sets: number; rep_min: number; rep_max: number; position: number; notes: string | null; rest_sec: number | null };

function dayWithItems(userId: number, weekday: number) {
  const day = db.prepare("SELECT id, weekday, name FROM workout_days WHERE user_id = ? AND weekday = ?").get(userId, weekday) as
    { id: number; weekday: number; name: string } | undefined;
  if (!day) return null;
  const items = (db.prepare(`
    SELECT i.id, i.exercise_id, e.name, e.muscle, i.sets, i.rep_min, i.rep_max, i.position, i.notes, i.rest_sec
    FROM workout_items i JOIN exercises e ON e.id = i.exercise_id WHERE i.day_id = ? ORDER BY i.position`).all(day.id) as ItemRow[])
    .map((i) => ({ ...i, images: mediaFor(i.exercise_id, i.name).images }));
  return { ...day, items };
}

app.get("/api/days", (req, res) => {
  const days = (db.prepare("SELECT weekday FROM workout_days WHERE user_id = ? ORDER BY weekday").all(req.userId) as { weekday: number }[])
    .map((d) => dayWithItems(req.userId, d.weekday));
  res.json(days);
});

// Cria/substitui o treino de um dia da semana
app.put("/api/days/:weekday", (req, res) => {
  const weekday = Number(req.params.weekday);
  const { name, items } = req.body ?? {};
  if (!(weekday >= 1 && weekday <= 7) || !name || !Array.isArray(items))
    return res.status(400).json({ error: "weekday 1–7, name e items[] são obrigatórios" });
  // O editor não manda observações nem descanso: replaceDay preserva o que já estava salvo para o mesmo exercício
  db.transaction(() => replaceDay(req.userId, weekday, name, items))();
  res.json(dayWithItems(req.userId, weekday));
});

// Descanso de um exercício da divisão (segundos; null = automático pela faixa de repetições)
app.put("/api/workout-items/:id/rest", (req, res) => {
  const rest = req.body?.rest_sec == null ? null : Math.round(Number(req.body.rest_sec));
  if (rest != null && !(rest >= 15 && rest <= 600)) return res.status(400).json({ error: "Descanso entre 15 s e 10 min." });
  const r = db.prepare(`UPDATE workout_items SET rest_sec = ? WHERE id = ? AND day_id IN (SELECT id FROM workout_days WHERE user_id = ?)`)
    .run(rest, Number(req.params.id), req.userId);
  if (!r.changes) return res.status(404).json({ error: "Exercício não encontrado na sua divisão." });
  res.json({ ok: true, rest_sec: rest });
});

app.delete("/api/days/:weekday", (req, res) => {
  db.prepare("DELETE FROM workout_days WHERE user_id = ? AND weekday = ?").run(req.userId, Number(req.params.weekday));
  res.json({ ok: true });
});

app.get("/api/plan", (req, res) => {
  const raw = getSettings(req.userId).plan_answers;
  res.json({ answers: raw ? JSON.parse(raw) : null });
});

// Substitui a divisão inteira pelo plano gerado (o histórico de cargas é mantido)
app.post("/api/plan/apply", (req, res) => {
  const plan = buildPlan(req.body?.answers);
  applyPlan(req.userId, plan);
  res.json(plan);
});

// Treino de uma data (padrão: hoje) com sugestão de carga e séries já registradas
app.get("/api/workout", (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const weekday = req.query.weekday ? Number(req.query.weekday) : weekdayOf(date);
  const day = dayWithItems(req.userId, weekday);
  const s = db.prepare("SELECT name, done, total, finished_at FROM workout_sessions WHERE user_id = ? AND date = ?").get(req.userId, date) as
    { name: string; done: string; total: number; finished_at: string } | undefined;
  const session = s ? { ...s, done: JSON.parse(s.done) as string[] } : null;
  if (!day) return res.json({ date, weekday, rest: true, items: [], session });
  const logsStmt = db.prepare("SELECT id, set_number, weight, reps, rir FROM set_logs WHERE user_id = ? AND exercise_id = ? AND date = ? ORDER BY set_number");
  res.json({
    date, weekday, rest: false, name: day.name, session,
    items: day.items.map((it) => ({
      ...it,
      suggestion: suggest(req.userId, it.exercise_id, it.sets, it.rep_min, it.rep_max, date),
      logged: logsStmt.all(req.userId, it.exercise_id, date),
    })),
  });
});

// Histórico: dias com séries registradas ou treino finalizado, com volume e recordes de carga do dia
app.get("/api/history", (req, res) => {
  const u = req.userId;
  const days = Math.min(365, Math.max(7, Number(req.query.days) || 90));
  const logs = db.prepare(`
    SELECT l.date, l.exercise_id, e.name, e.muscle, l.set_number, l.weight, l.reps
    FROM set_logs l JOIN exercises e ON e.id = l.exercise_id
    WHERE l.user_id = ? AND l.date >= date(?, ?) ORDER BY l.date DESC, l.id`).all(u, today(), `-${days} days`) as
    { date: string; exercise_id: string; name: string; muscle: string; set_number: number; weight: number; reps: number }[];
  const sessions = db.prepare("SELECT date, name, done, total FROM workout_sessions WHERE user_id = ? AND date >= date(?, ?)")
    .all(u, today(), `-${days} days`) as { date: string; name: string; done: string; total: number }[];
  // Maior carga já usada ANTES de cada data, por exercício (para marcar recordes)
  const prevMax = db.prepare("SELECT MAX(weight) AS w FROM set_logs WHERE user_id = ? AND exercise_id = ? AND date < ?");

  const byDate = new Map<string, { date: string; name: string | null; finished: boolean; done: number; total: number;
    exercises: { exercise_id: string; name: string; muscle: string; sets: { weight: number; reps: number }[]; pr: boolean }[] }>();
  const day = (date: string) => {
    let d = byDate.get(date);
    if (!d) { d = { date, name: null, finished: false, done: 0, total: 0, exercises: [] }; byDate.set(date, d); }
    return d;
  };
  for (const s of sessions) Object.assign(day(s.date), { name: s.name, finished: true, done: JSON.parse(s.done).length, total: s.total });
  for (const l of logs) {
    const d = day(l.date);
    let ex = d.exercises.find((e) => e.exercise_id === l.exercise_id);
    if (!ex) { ex = { exercise_id: l.exercise_id, name: l.name, muscle: l.muscle, sets: [], pr: false }; d.exercises.push(ex); }
    ex.sets.push({ weight: l.weight, reps: l.reps });
  }
  const out = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date)).map((d) => {
    for (const ex of d.exercises) {
      const before = (prevMax.get(u, ex.exercise_id, d.date) as { w: number | null }).w;
      ex.pr = before != null && Math.max(...ex.sets.map((s) => s.weight)) > before;
    }
    const sets = d.exercises.reduce((a, e) => a + e.sets.length, 0);
    const volume = Math.round(d.exercises.reduce((a, e) => a + e.sets.reduce((b, s) => b + s.weight * s.reps, 0), 0));
    return { ...d, name: d.name ?? dayName(u, d.date), sets, volume };
  });
  res.json(out);
});

function dayName(userId: number, date: string) {
  const r = db.prepare("SELECT name FROM workout_days WHERE user_id = ? AND weekday = ?").get(userId, weekdayOf(date)) as { name: string } | undefined;
  return r?.name ?? "Treino";
}

// Finaliza o treino do dia com os exercícios marcados como feitos (não cria séries: as cargas continuam vindo dos registros)
app.post("/api/workout/finish", (req, res) => {
  const { date = today(), exercise_ids } = req.body ?? {};
  if (!isDate(date) || !Array.isArray(exercise_ids)) return res.status(400).json({ error: "date e exercise_ids[] são obrigatórios" });
  const day = dayWithItems(req.userId, weekdayOf(date));
  const planned = new Set(day?.items.map((i) => i.exercise_id) ?? []);
  const done = [...new Set(exercise_ids.map(String))].filter((id) => planned.size === 0 || planned.has(id));
  db.prepare(`INSERT INTO workout_sessions (user_id, date, name, done, total) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(user_id, date) DO UPDATE SET name = excluded.name, done = excluded.done, total = excluded.total, finished_at = datetime('now')`)
    .run(req.userId, date, day?.name ?? "Treino extra", JSON.stringify(done), planned.size);
  // Horário da primeira e da última série (UTC): o app usa para gravar o treino no app Saúde
  const span = db.prepare("SELECT MIN(created_at) AS first, MAX(created_at) AS last, COUNT(*) AS sets FROM set_logs WHERE user_id = ? AND date = ?")
    .get(req.userId, date) as { first: string | null; last: string | null; sets: number };
  const iso = (t: string | null) => (t ? new Date(t.replace(" ", "T") + "Z").toISOString() : null);
  res.json({ ok: true, done: done.length, total: planned.size, name: day?.name ?? "Treino extra",
    first_set_at: iso(span.first), last_set_at: iso(span.last), sets: span.sets });
});

app.delete("/api/workout/finish", (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  db.prepare("DELETE FROM workout_sessions WHERE user_id = ? AND date = ?").run(req.userId, date);
  res.json({ ok: true });
});

// Registra (ou corrige) uma série
app.post("/api/logs", (req, res) => {
  const { date = today(), exercise_id, set_number, weight, reps, rir = null } = req.body ?? {};
  if (!isDate(date) || !exercise_id || !(set_number >= 1) || !(weight >= 0) || !(reps >= 0))
    return res.status(400).json({ error: "date, exercise_id, set_number, weight e reps são obrigatórios" });
  const rirVal = rir == null || rir === "" ? null : Math.max(0, Math.min(10, Math.round(Number(rir))));
  const id = db.transaction(() => {
    db.prepare("DELETE FROM set_logs WHERE user_id = ? AND date = ? AND exercise_id = ? AND set_number = ?").run(req.userId, date, exercise_id, set_number);
    return db.prepare("INSERT INTO set_logs (user_id, date, exercise_id, set_number, weight, reps, rir) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(req.userId, date, exercise_id, set_number, weight, reps, Number.isNaN(rirVal) ? null : rirVal).lastInsertRowid;
  })();
  res.status(201).json({ id: Number(id) });
});

app.delete("/api/logs/:id", (req, res) => {
  db.prepare("DELETE FROM set_logs WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.userId);
  res.json({ ok: true });
});

// ======================= DIETA =======================
type MealRow = { id: number; time: string; name: string; items: string; protein_g: number; kcal: number; position: number };

app.get("/api/diet", (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const s = getSettings(req.userId);
  const meals = (db.prepare("SELECT id, time, name, items, protein_g, kcal, position FROM diet_meals WHERE user_id = ? ORDER BY position").all(req.userId) as MealRow[])
    .map((m) => ({ ...m, items: JSON.parse(m.items) as string[] }));
  const done = new Set((db.prepare(`SELECT c.meal_id FROM diet_checks c JOIN diet_meals m ON m.id = c.meal_id
                                    WHERE c.date = ? AND m.user_id = ?`).all(date, req.userId) as { meal_id: number }[]).map((r) => r.meal_id));
  const row = db.prepare("SELECT water_ml, creatine, sleep_h, extra_protein_g, extra_kcal FROM daily_log WHERE user_id = ? AND date = ?")
    .get(req.userId, date) as Record<string, number> | undefined;
  const daily = row ?? { water_ml: 0, creatine: 0, sleep_h: null, extra_protein_g: 0, extra_kcal: 0 };
  const eaten = meals.filter((m) => done.has(m.id));
  const foods = (db.prepare(`SELECT id, description, items, kcal, protein_g, carbs_g, fat_g, source, created_at FROM food_logs
                             WHERE user_id = ? AND date = ? ORDER BY id`).all(req.userId, date) as (Record<string, unknown> & { items: string })[])
    .map((f) => ({ ...f, items: JSON.parse(f.items) })) as unknown as { kcal: number; protein_g: number; carbs_g: number; fat_g: number }[];
  const sum = (k: "kcal" | "protein_g" | "carbs_g" | "fat_g") => foods.reduce((a, f) => a + f[k], 0);
  res.json({
    date,
    meals: meals.map((m) => ({ ...m, done: done.has(m.id) })),
    foods,
    daily,
    totals: {
      protein_g: eaten.reduce((a, m) => a + m.protein_g, 0) + (daily.extra_protein_g ?? 0) + sum("protein_g"),
      kcal: eaten.reduce((a, m) => a + m.kcal, 0) + (daily.extra_kcal ?? 0) + sum("kcal"),
      carbs_g: sum("carbs_g"),
      fat_g: sum("fat_g"),
    },
    goals: { kcal: Number(s.goal_kcal), protein_g: Number(s.goal_protein_g), water_ml: Number(s.goal_water_ml), sleep_h: Number(s.goal_sleep_h) },
  });
});

const ownsMeal = (userId: number, mealId: unknown) =>
  !!db.prepare("SELECT 1 FROM diet_meals WHERE id = ? AND user_id = ?").get(Number(mealId), userId);

app.post("/api/diet/check", (req, res) => {
  const { date = today(), meal_id, done } = req.body ?? {};
  if (!isDate(date) || !meal_id) return res.status(400).json({ error: "date e meal_id são obrigatórios" });
  if (!ownsMeal(req.userId, meal_id)) return res.status(404).json({ error: "Refeição não encontrada" });
  if (done) db.prepare("INSERT OR IGNORE INTO diet_checks (date, meal_id) VALUES (?, ?)").run(date, meal_id);
  else db.prepare("DELETE FROM diet_checks WHERE date = ? AND meal_id = ?").run(date, meal_id);
  res.json({ ok: true });
});

app.put("/api/diet/daily", (req, res) => {
  const { date = today(), ...patch } = req.body ?? {};
  if (!isDate(date)) return res.status(400).json({ error: "date inválida" });
  const allowed = ["water_ml", "creatine", "sleep_h", "extra_protein_g", "extra_kcal"] as const;
  db.prepare("INSERT OR IGNORE INTO daily_log (user_id, date) VALUES (?, ?)").run(req.userId, date);
  for (const k of allowed) {
    if (k in patch) db.prepare(`UPDATE daily_log SET ${k} = ? WHERE user_id = ? AND date = ?`)
      .run(k === "creatine" ? (patch[k] ? 1 : 0) : patch[k], req.userId, date);
  }
  res.json(db.prepare("SELECT * FROM daily_log WHERE user_id = ? AND date = ?").get(req.userId, date));
});

// ---------- Comida registrada no dia (com ou sem IA) ----------
// A foto do prato é lida só da memória e não é salva no servidor.
const foodPhoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
});

app.post("/api/diet/estimate", foodPhoto.single("photo"), wrap(async (req, res) => {
  if (needsAiConsent(req, res)) return;
  const text = String(req.body?.text ?? "").slice(0, 1000);
  const maxBytes = aiProvider() === "anthropic" ? 5 * 1024 * 1024 : 15 * 1024 * 1024;
  const fromJson = imageFromBody(req.body, maxBytes);
  if (typeof fromJson === "string") return res.status(400).json({ error: fromJson });
  if (fromJson?.mime === "image/heic") return res.status(400).json({ error: "Foto em HEIC não é suportada aqui. Use JPEG." });
  const img = fromJson ?? (req.file ? { mime: sniffImage(req.file.buffer) ?? req.file.mimetype, buffer: req.file.buffer } : null);
  if (!text.trim() && !img) return res.status(400).json({ error: "Descreva o que comeu ou envie uma foto." });
  if (img && img.buffer.length > maxBytes) return res.status(400).json({ error: "Foto grande demais. Tire de novo ou escolha outra." });
  res.json(await estimateFood(text, img ? { mime: img.mime, data: img.buffer.toString("base64") } : undefined, req.userId));
}));

app.post("/api/diet/foods", (req, res) => {
  const { date = today(), description, items = [], source = "manual" } = req.body ?? {};
  if (!isDate(date) || !String(description ?? "").trim()) return res.status(400).json({ error: "date e description são obrigatórios" });
  const num = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
  const list = (Array.isArray(items) ? items : []).slice(0, 30).map((i: Record<string, unknown>) => ({
    name: String(i.name ?? "").slice(0, 80), amount: String(i.amount ?? "").slice(0, 40),
    kcal: num(i.kcal), protein_g: num(i.protein_g), carbs_g: num(i.carbs_g), fat_g: num(i.fat_g),
  }));
  // Com itens, o total é a soma deles; sem itens (lançamento manual), usa os números enviados
  const t = list.length ? sumFoods(list) : { kcal: num(req.body.kcal), protein_g: num(req.body.protein_g), carbs_g: num(req.body.carbs_g), fat_g: num(req.body.fat_g) };
  const id = db.prepare(`INSERT INTO food_logs (user_id, date, description, items, kcal, protein_g, carbs_g, fat_g, source)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(req.userId, date, String(description).trim().slice(0, 200), JSON.stringify(list), t.kcal, t.protein_g, t.carbs_g, t.fat_g,
      ["manual", "texto", "foto"].includes(source) ? source : "manual").lastInsertRowid;
  res.status(201).json({ id: Number(id), ...t });
});

app.delete("/api/diet/foods/:id", (req, res) => {
  db.prepare("DELETE FROM food_logs WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.userId);
  res.json({ ok: true });
});

// Substitui o plano alimentar inteiro
app.put("/api/diet/meals", (req, res) => {
  const meals = req.body?.meals;
  if (!Array.isArray(meals)) return res.status(400).json({ error: "meals[] obrigatório" });
  db.transaction(() => {
    const keep = meals.filter((m: { id?: number }) => m.id && ownsMeal(req.userId, m.id)).map((m: { id: number }) => m.id);
    db.prepare(`DELETE FROM diet_meals WHERE user_id = ? ${keep.length ? `AND id NOT IN (${keep.map(() => "?").join(",")})` : ""}`).run(req.userId, ...keep);
    meals.forEach((m: { id?: number; time: string; name: string; items: string[]; protein_g: number; kcal: number }, i: number) => {
      if (m.id && keep.includes(m.id)) db.prepare("UPDATE diet_meals SET time=?, name=?, items=?, protein_g=?, kcal=?, position=? WHERE id=? AND user_id=?")
        .run(m.time, m.name, JSON.stringify(m.items), m.protein_g, m.kcal, i, m.id, req.userId);
      else db.prepare("INSERT INTO diet_meals (user_id, time, name, items, protein_g, kcal, position) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(req.userId, m.time, m.name, JSON.stringify(m.items), m.protein_g, m.kcal, i);
    });
  })();
  res.json({ ok: true });
});

// ======================= EVOLUÇÃO =======================
app.get("/api/progress", (req, res) => {
  const u = req.userId;
  const metrics = db.prepare("SELECT id, date, weight, waist FROM body_metrics WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 120").all(u);
  // semana começando na segunda-feira
  const weekly = db.prepare(`
    SELECT date(date, 'weekday 0', '-6 days') AS week,
           ROUND(AVG(weight), 1) AS avg_weight, COUNT(weight) AS weigh_ins,
           (SELECT waist FROM body_metrics b2 WHERE b2.user_id = b1.user_id AND b2.waist IS NOT NULL
              AND date(b2.date, 'weekday 0', '-6 days') = date(b1.date, 'weekday 0', '-6 days')
              ORDER BY b2.date DESC LIMIT 1) AS waist
    FROM body_metrics b1 WHERE b1.user_id = ? GROUP BY week ORDER BY week DESC LIMIT 16`).all(u);
  const photos = db.prepare("SELECT id, date, pose, filename FROM photos WHERE user_id = ? ORDER BY date DESC, id DESC").all(u);
  res.json({ metrics, weekly, photos });
});

app.post("/api/metrics", (req, res) => {
  const { date = today(), weight = null, waist = null } = req.body ?? {};
  if (!isDate(date) || (weight == null && waist == null)) return res.status(400).json({ error: "Informe peso e/ou cintura" });
  const id = db.prepare("INSERT INTO body_metrics (user_id, date, weight, waist) VALUES (?, ?, ?, ?)").run(req.userId, date, weight, waist).lastInsertRowid;
  res.status(201).json({ id: Number(id) });
});

app.delete("/api/metrics/:id", (req, res) => {
  db.prepare("DELETE FROM body_metrics WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.userId);
  res.json({ ok: true });
});

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${path.extname(file.originalname).toLowerCase() || ".jpg"}`),
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(jpeg|png|webp|heic)$/.test(file.mimetype)),
});

app.post("/api/photos", upload.single("photo"), (req, res) => {
  // Aceita a foto em base64 no JSON (app atual) ou como arquivo multipart
  let filename = req.file?.filename;
  if (!filename) {
    const img = imageFromBody(req.body, 15 * 1024 * 1024);
    if (typeof img === "string") return res.status(400).json({ error: img });
    if (!img) return res.status(400).json({ error: "Envie uma imagem (jpeg/png/webp)" });
    filename = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${IMAGE_EXT[img.mime]}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), img.buffer);
  }
  const date = isDate(req.body.date) ? req.body.date : today();
  const pose = ["frente", "lado", "costas"].includes(req.body.pose) ? req.body.pose : "frente";
  const id = db.prepare("INSERT INTO photos (user_id, date, pose, filename) VALUES (?, ?, ?, ?)").run(req.userId, date, pose, filename).lastInsertRowid;
  res.status(201).json({ id: Number(id), filename });
});

app.delete("/api/photos/:id", (req, res) => {
  const p = db.prepare("SELECT filename FROM photos WHERE id = ? AND user_id = ?").get(Number(req.params.id), req.userId) as { filename: string } | undefined;
  if (p) { fs.rmSync(path.join(UPLOAD_DIR, p.filename), { force: true }); db.prepare("DELETE FROM photos WHERE id = ?").run(Number(req.params.id)); }
  res.json({ ok: true });
});

// Análise das fotos da semana com IA (compara com um check-in anterior)
app.post("/api/photos/analyze", wrap(async (req, res) => {
  if (needsAiConsent(req, res)) return;
  res.json(await analyzePhotos(req.userId));
}));

app.get("/api/photos/analyses", (req, res) => {
  res.json(db.prepare("SELECT id, date, content, created_at FROM photo_analyses WHERE user_id = ? ORDER BY id DESC LIMIT 20").all(req.userId));
});

app.delete("/api/photos/analyses/:id", (req, res) => {
  db.prepare("DELETE FROM photo_analyses WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.userId);
  res.json({ ok: true });
});

// Relatório semanal da IA
app.get("/api/reports/weekly", (req, res) => {
  res.json(db.prepare("SELECT id, week, content, created_at FROM weekly_reports WHERE user_id = ? ORDER BY week DESC LIMIT 12").all(req.userId));
});
app.post("/api/reports/weekly", wrap(async (req, res) => {
  if (needsAiConsent(req, res)) return;
  res.json(await weeklyReport(req.userId));
}));

// ---- App Saúde (Apple Health / Apple Watch / relógios que sincronizam com o Saúde) ----
// O app lê do Saúde e manda um resumo; o servidor guarda e usa no Coach, no relatório e no peso.
app.post("/api/health/sync", (req, res) => {
  const u = req.userId;
  const { days = [], workouts = [], weights = [] } = req.body ?? {};
  if (!Array.isArray(days) || !Array.isArray(workouts) || !Array.isArray(weights)) return res.status(400).json({ error: "Formato inválido" });
  const int = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
  const out = { days: 0, workouts: 0, weights: 0, sleep: 0 };
  db.transaction(() => {
    const upDay = db.prepare(`INSERT INTO health_daily (user_id, date, steps, active_kcal, resting_hr, sleep_h) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, date) DO UPDATE SET steps = excluded.steps, active_kcal = excluded.active_kcal,
        resting_hr = COALESCE(excluded.resting_hr, resting_hr), sleep_h = COALESCE(excluded.sleep_h, sleep_h)`);
    // Sono do relógio preenche o diário só quando a pessoa não anotou
    const sleepLog = db.prepare(`INSERT INTO daily_log (user_id, date, sleep_h) VALUES (?, ?, ?)
      ON CONFLICT(user_id, date) DO UPDATE SET sleep_h = COALESCE(daily_log.sleep_h, excluded.sleep_h)`);
    for (const d of days.slice(0, 60)) {
      if (!isDate(d?.date)) continue;
      const sleep = d.sleep_h == null ? null : Math.round(Number(d.sleep_h) * 10) / 10;
      upDay.run(u, d.date, int(d.steps), int(d.active_kcal), int(d.resting_hr), sleep);
      out.days++;
      if (sleep != null && sleep > 0) { sleepLog.run(u, d.date, sleep); out.sleep++; }
    }
    const upW = db.prepare(`INSERT INTO health_workouts (user_id, uuid, date, activity, duration_min, kcal, source) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, uuid) DO UPDATE SET duration_min = excluded.duration_min, kcal = excluded.kcal`);
    for (const w of workouts.slice(0, 200)) {
      if (!w?.uuid || !isDate(w?.date)) continue;
      upW.run(u, String(w.uuid).slice(0, 64), w.date, String(w.activity ?? "Treino").slice(0, 40), Math.round(Number(w.duration_min) * 10) / 10 || 0, int(w.kcal), String(w.source ?? "").slice(0, 60) || null);
      out.workouts++;
    }
    // Peso da balança/Saúde: entra no registro só se o dia ainda não tem peso
    const hasWeight = db.prepare("SELECT 1 FROM body_metrics WHERE user_id = ? AND date = ? AND weight IS NOT NULL");
    const insW = db.prepare("INSERT INTO body_metrics (user_id, date, weight) VALUES (?, ?, ?)");
    for (const w of weights.slice(0, 120)) {
      const kg = Math.round(Number(w?.kg) * 10) / 10;
      if (!isDate(w?.date) || !(kg >= 30 && kg <= 300) || hasWeight.get(u, w.date)) continue;
      insW.run(u, w.date, kg);
      out.weights++;
    }
  })();
  setSettings(u, { health_synced_at: new Date().toISOString() });
  res.json({ ok: true, ...out });
});

app.get("/api/health/summary", (req, res) => {
  const days = db.prepare("SELECT date, steps, active_kcal, resting_hr, sleep_h FROM health_daily WHERE user_id = ? ORDER BY date DESC LIMIT 14").all(req.userId);
  const workouts = db.prepare("SELECT uuid, date, activity, duration_min, kcal, source FROM health_workouts WHERE user_id = ? ORDER BY date DESC LIMIT 20").all(req.userId);
  res.json({ synced_at: getSettings(req.userId).health_synced_at ?? null, days, workouts });
});

// Status: backup e custo da IA no mês
app.get("/api/status", (req, res) => {
  const month = today().slice(0, 7);
  const ai = db.prepare(`SELECT feature, COUNT(*) AS calls, ROUND(SUM(cost_usd), 4) AS cost FROM ai_usage
    WHERE user_id = ? AND substr(created_at, 1, 7) = ? GROUP BY feature ORDER BY cost DESC`).all(req.userId, month) as { feature: string; calls: number; cost: number }[];
  const total = ai.reduce((a, x) => a + (x.cost ?? 0), 0);
  res.json({ backup: backupStatus(), ai: { month, total: Math.round(total * 10000) / 10000, by_feature: ai } });
});
app.post("/api/backup", wrap(async (_req, res) => {
  await runBackup();
  res.json(backupStatus());
}));

// Fotos só para o dono
app.get("/photos/:filename", (req, res) => {
  const p = db.prepare("SELECT filename FROM photos WHERE filename = ? AND user_id = ?").get(req.params.filename, req.userId) as { filename: string } | undefined;
  if (!p) return res.status(404).end();
  res.sendFile(path.join(UPLOAD_DIR, p.filename));
});

// ======================= METAS / PERFIL =======================
const EDITABLE_SETTINGS = ["goal_kcal", "goal_protein_g", "goal_water_ml", "goal_sleep_h", "profile_notes"];
app.get("/api/settings", (req, res) => res.json(getSettings(req.userId)));
app.put("/api/settings", (req, res) => {
  const body = req.body ?? {};
  setSettings(req.userId, Object.fromEntries(Object.entries(body).filter(([k]) => EDITABLE_SETTINGS.includes(k))));
  res.json(getSettings(req.userId));
});

// ======================= COACH (Claude) =======================
app.get("/api/coach/messages", (req, res) => {
  const rows = (db.prepare(`SELECT m.id, m.role, m.content, m.created_at, p.id AS p_id, p.data AS p_data, p.status AS p_status
    FROM coach_messages m LEFT JOIN coach_proposals p ON p.message_id = m.id
    WHERE m.user_id = ? ORDER BY m.id DESC LIMIT 50`).all(req.userId) as
    { id: number; role: string; content: string; created_at: string; p_id: number | null; p_data: string | null; p_status: string | null }[]).reverse();
  // Só a proposta aplicada mais recente pode ser desfeita (desfazer uma antiga apagaria mudanças posteriores)
  const lastApplied = (db.prepare("SELECT id FROM coach_proposals WHERE user_id = ? AND status = 'applied' ORDER BY applied_at DESC, id DESC LIMIT 1")
    .get(req.userId) as { id: number } | undefined)?.id;
  res.json(rows.map(({ p_id, p_data, p_status, ...m }) => ({
    ...m,
    proposal: p_id ? { id: p_id, status: p_status, can_undo: p_id === lastApplied, ...JSON.parse(p_data!) } : null,
  })));
});
app.post("/api/coach/proposals/:id/apply", (req, res) => res.json(applyProposal(req.userId, Number(req.params.id))));
app.post("/api/coach/proposals/:id/discard", (req, res) => res.json(discardProposal(req.userId, Number(req.params.id))));
app.post("/api/coach/proposals/:id/undo", (req, res) => res.json(undoProposal(req.userId, Number(req.params.id))));
app.delete("/api/coach/messages", (req, res) => {
  db.prepare("DELETE FROM coach_messages WHERE user_id = ?").run(req.userId);
  res.json({ ok: true });
});
app.post("/api/coach", wrap(async (req, res) => {
  if (needsAiConsent(req, res)) return;
  const { message, includePhotos = false } = req.body ?? {};
  if (!message || typeof message !== "string") return res.status(400).json({ error: "message obrigatório" });
  const { reply, proposal } = await askCoach(req.userId, message, !!includePhotos);
  res.json({ reply, proposal });
}));

// ---------- erros ----------
app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  // Erros do body-parser (JSON inválido, corpo grande demais) já vêm com status 4xx
  const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) res.locals.error = err;
  res.status(status).json({ error: err.message ?? "Erro interno" });
});

const PORT = Number(process.env.PORT ?? 3333);

// Um servidor só: se outro já está rodando (outra janela ou a tarefa), este não sobe.
// Sem isso, várias cópias abriam o ngrok e faziam backup ao mesmo tempo.
const PID_FILE = path.join(DATA_DIR, "server.pid");
try {
  const other = Number(fs.readFileSync(PID_FILE, "utf8"));
  if (other && other !== process.pid) {
    let alive = false;
    try { process.kill(other, 0); alive = true; } catch { /* processo não existe mais */ }
    if (alive) {
      log.error(`⛔ Já existe um servidor do Treino rodando (processo ${other}). Feche a outra janela ou use só a tarefa "Treino Servidor".`);
      process.exit(1);
    }
  }
} catch { /* sem arquivo: primeira vez */ }
fs.writeFileSync(PID_FILE, String(process.pid));
const releasePid = () => { try { if (fs.readFileSync(PID_FILE, "utf8") === String(process.pid)) fs.rmSync(PID_FILE); } catch { /* ok */ } };
process.on("exit", releasePid);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(sig, () => process.exit(0));

const server = app.listen(PORT, "0.0.0.0", () => {
  log.info(`🏋️  Servidor do Treino rodando em http://0.0.0.0:${PORT}`);
  log.info(`📝 Log em ${LOG_FILE()}`);
  log.info(INVITE ? "🔒 Cadastro exige o código de convite (APP_TOKEN)" : "⚠️  Sem APP_TOKEN: qualquer aparelho na sua rede pode criar conta");
  startPublicTunnel();
  scheduleBackups();
});server.on("error", (e: NodeJS.ErrnoException) => {
  log.error(e.code === "EADDRINUSE" ? `⛔ A porta ${PORT} já está em uso por outro programa.` : `⛔ Servidor não subiu: ${e.message}`);
  process.exit(1);
});


/** Endereço fixo na internet (ngrok): o app publicado acessa o servidor de qualquer rede (Wi-Fi ou 4G/5G). */
async function startPublicTunnel(attempt = 1): Promise<void> {
  const authtoken = process.env.NGROK_AUTHTOKEN?.trim();
  const domain = process.env.NGROK_DOMAIN?.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (!authtoken || !domain) {
    log.info("🌐 Sem NGROK_AUTHTOKEN/NGROK_DOMAIN no .env: servidor só na rede local");
    return;
  }
  try {
    const ngrok = await import("@ngrok/ngrok");
    const listener = await ngrok.forward({ addr: PORT, authtoken, domain });
    log.info(`🌐 Endereço público (use no app): ${listener.url()}`);
  } catch (e) {
    // Sem internet no boot, por exemplo: tenta de novo (até 1 min entre tentativas)
    const wait = Math.min(60, 5 * attempt);
    log.error(`🌐 Túnel ngrok falhou (${(e as Error).message}). Tentando de novo em ${wait}s`);
    setTimeout(() => void startPublicTunnel(attempt + 1), wait * 1000);
  }
}
