import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { seed } from "./seed.js";

export const DATA_DIR = process.env.DATA_DIR ?? path.resolve("data");
export const UPLOAD_DIR = path.join(DATA_DIR, "photos");
export const MEDIA_DIR = path.join(DATA_DIR, "media");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const DB_FILE = path.join(DATA_DIR, "treino.db");
const SCHEMA_VERSION = 2;

// O banco antigo (v1, de um usuário só) não tem contas. Ele é guardado como backup e um novo banco é criado.
function backupLegacy() {
  if (!fs.existsSync(DB_FILE)) return;
  const probe = new Database(DB_FILE);
  const version = probe.pragma("user_version", { simple: true }) as number;
  const hasUsers = !!probe.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get();
  probe.close();
  if (version >= SCHEMA_VERSION || hasUsers) return;
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  for (const ext of ["", "-wal", "-shm"]) {
    if (fs.existsSync(DB_FILE + ext)) fs.renameSync(DB_FILE + ext, path.join(DATA_DIR, `treino-v1-backup-${stamp}.db${ext}`));
  }
  console.log(`📦 Banco antigo (sem contas) guardado como treino-v1-backup-${stamp}.db`);
}
backupLegacy();

export const db = new Database(DB_FILE);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  sex TEXT NOT NULL CHECK (sex IN ('m','f')),
  birth_year INTEGER NOT NULL,
  height_cm REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS exercises (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  muscle TEXT NOT NULL,
  equipment TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('compound','isolation')),
  execution TEXT NOT NULL,
  mistakes TEXT NOT NULL,
  substitutes TEXT NOT NULL DEFAULT '[]',
  video_id TEXT                         -- vídeo do YouTube (pode ser trocado pelo app)
);
CREATE TABLE IF NOT EXISTS workout_days (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL,             -- 1=seg ... 7=dom
  name TEXT NOT NULL,
  UNIQUE (user_id, weekday)
);
CREATE TABLE IF NOT EXISTS workout_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day_id INTEGER NOT NULL REFERENCES workout_days(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercises(id),
  sets INTEGER NOT NULL,
  rep_min INTEGER NOT NULL,
  rep_max INTEGER NOT NULL,
  position INTEGER NOT NULL,
  notes TEXT
);
CREATE TABLE IF NOT EXISTS set_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  exercise_id TEXT NOT NULL REFERENCES exercises(id),
  set_number INTEGER NOT NULL,
  weight REAL NOT NULL,
  reps INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_set_logs_user_ex_date ON set_logs(user_id, exercise_id, date);
CREATE TABLE IF NOT EXISTS body_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  weight REAL,
  waist REAL
);
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  pose TEXT NOT NULL DEFAULT 'frente',
  filename TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS diet_meals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  time TEXT NOT NULL,
  name TEXT NOT NULL,
  items TEXT NOT NULL,                 -- JSON string[]
  protein_g INTEGER NOT NULL DEFAULT 0,
  kcal INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS diet_checks (
  date TEXT NOT NULL,
  meal_id INTEGER NOT NULL REFERENCES diet_meals(id) ON DELETE CASCADE,
  PRIMARY KEY (date, meal_id)
);
CREATE TABLE IF NOT EXISTS daily_log (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  water_ml INTEGER NOT NULL DEFAULT 0,
  creatine INTEGER NOT NULL DEFAULT 0,
  sleep_h REAL,
  extra_protein_g INTEGER NOT NULL DEFAULT 0,
  extra_kcal INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, date)
);
CREATE TABLE IF NOT EXISTS user_settings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
CREATE TABLE IF NOT EXISTS coach_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS workout_sessions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  name TEXT NOT NULL,
  done TEXT NOT NULL DEFAULT '[]',     -- JSON: ids dos exercícios feitos
  total INTEGER NOT NULL DEFAULT 0,    -- exercícios previstos no dia
  finished_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, date)
);
CREATE TABLE IF NOT EXISTS photo_analyses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,                  -- data do check-in analisado
  photo_ids TEXT NOT NULL DEFAULT '[]',
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS coach_proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id INTEGER REFERENCES coach_messages(id) ON DELETE CASCADE,
  data TEXT NOT NULL,                  -- JSON: { title, summary, days: [...], remove: [...] }
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','applied','discarded','undone')),
  backup TEXT,                         -- JSON: divisão como estava antes de aplicar (para desfazer)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  applied_at TEXT
);
CREATE TABLE IF NOT EXISTS ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature TEXT NOT NULL,               -- coach | comida | fotos | relatorio
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS weekly_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week TEXT NOT NULL,                  -- segunda-feira da semana analisada
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS health_daily (    -- resumo diário vindo do app Saúde (iPhone/Apple Watch/relógios)
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  steps INTEGER,
  active_kcal INTEGER,
  resting_hr INTEGER,
  sleep_h REAL,
  PRIMARY KEY (user_id, date)
);
CREATE TABLE IF NOT EXISTS health_workouts (  -- treinos registrados no relógio/app Saúde
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  uuid TEXT NOT NULL,
  date TEXT NOT NULL,
  activity TEXT NOT NULL,
  duration_min REAL NOT NULL,
  kcal INTEGER,
  source TEXT,
  PRIMARY KEY (user_id, uuid)
);
CREATE TABLE IF NOT EXISTS food_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  description TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '[]',    -- JSON: itens estimados pela IA
  kcal INTEGER NOT NULL DEFAULT 0,
  protein_g INTEGER NOT NULL DEFAULT 0,
  carbs_g INTEGER NOT NULL DEFAULT 0,
  fat_g INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',  -- manual | texto | foto
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_food_logs_user_date ON food_logs(user_id, date);
`);
db.pragma(`user_version = ${SCHEMA_VERSION}`);

// Colunas adicionadas depois da criação do banco
const exCols = (db.prepare("PRAGMA table_info(exercises)").all() as { name: string }[]).map((c) => c.name);
if (!exCols.includes("video_id")) db.exec("ALTER TABLE exercises ADD COLUMN video_id TEXT");
// Descanso por exercício (segundos; vazio = automático pela faixa de reps) e RIR por série (reps que sobraram)
const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
if (!cols("workout_items").includes("rest_sec")) db.exec("ALTER TABLE workout_items ADD COLUMN rest_sec INTEGER");
if (!cols("set_logs").includes("rir")) db.exec("ALTER TABLE set_logs ADD COLUMN rir INTEGER");

seed(db);

export function getSettings(userId: number): Record<string, string> {
  const rows = db.prepare("SELECT key, value FROM user_settings WHERE user_id = ?").all(userId) as { key: string; value: string }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export function setSettings(userId: number, values: Record<string, unknown>) {
  const up = db.prepare(`INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
                         ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`);
  for (const [k, v] of Object.entries(values)) up.run(userId, k, String(v));
}

export function today(): string {
  // Data local (YYYY-MM-DD) no fuso da máquina
  const d = new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}
