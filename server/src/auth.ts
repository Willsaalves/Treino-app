import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { db } from "./db.js";
import type { Answers } from "./generator.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { userId: number } }
}

// ---------- Senhas (scrypt) ----------
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [, salt, hash] = stored.split("$");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = crypto.scryptSync(password, Buffer.from(salt, "base64"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// ---------- Sessões ----------
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export function createSession(userId: number): string {
  const token = crypto.randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO sessions (token_hash, user_id) VALUES (?, ?)").run(sha(token), userId);
  return token;
}

export function deleteSession(token: string) {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha(token));
}

export function bearer(req: Request): string | null {
  const h = req.header("authorization");
  return h?.startsWith("Bearer ") ? h.slice(7).trim() : null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = bearer(req);
  const row = token
    ? (db.prepare("SELECT user_id FROM sessions WHERE token_hash = ?").get(sha(token)) as { user_id: number } | undefined)
    : undefined;
  if (!row) return res.status(401).json({ error: "Sessão expirada. Entre de novo." });
  req.userId = row.user_id;
  next();
}

// ---------- Perfil ----------
export type Profile = { sex: "m" | "f"; age: number; height_cm: number; weight_kg: number };

export function normalizeProfile(raw: any): Profile | string {
  const r = raw ?? {};
  const sex = r.sex === "f" ? "f" : r.sex === "m" ? "m" : null;
  const age = Math.round(Number(r.age));
  const height = Number(String(r.height_cm).replace(",", "."));
  const weight = Number(String(r.weight_kg).replace(",", "."));
  if (!sex) return "Informe o sexo.";
  if (!(age >= 12 && age <= 100)) return "Idade deve estar entre 12 e 100 anos.";
  if (!(height >= 120 && height <= 230)) return "Altura deve estar entre 120 e 230 cm.";
  if (!(weight >= 30 && weight <= 300)) return "Peso deve estar entre 30 e 300 kg.";
  return { sex, age, height_cm: height, weight_kg: weight };
}

export type PublicUser = { id: number; name: string; email: string; sex: "m" | "f"; age: number; height_cm: number };

export function publicUser(userId: number): PublicUser | null {
  const u = db.prepare("SELECT id, name, email, sex, birth_year, height_cm FROM users WHERE id = ?").get(userId) as
    { id: number; name: string; email: string; sex: "m" | "f"; birth_year: number; height_cm: number } | undefined;
  if (!u) return null;
  return { id: u.id, name: u.name, email: u.email, sex: u.sex, age: new Date().getFullYear() - u.birth_year, height_cm: u.height_cm };
}

// ---------- Metas diárias a partir do perfil e do objetivo ----------
// Gasto: Mifflin-St Jeor × fator de atividade pelos dias de treino. Ajuste pelo objetivo.
export function computeGoals(p: Profile, a: Answers) {
  const bmr = 10 * p.weight_kg + 6.25 * p.height_cm - 5 * p.age + (p.sex === "m" ? 5 : -161);
  const activity = a.days <= 2 ? 1.375 : a.days <= 4 ? 1.5 : 1.6;
  const adjust = { emagrecimento: 0.8, hipertrofia: 1.1, forca: 1.05, saude: 1 }[a.goal];
  const proteinPerKg = { emagrecimento: 2.2, hipertrofia: 2, forca: 2, saude: 1.6 }[a.goal];
  return {
    goal_kcal: Math.round((bmr * activity * adjust) / 50) * 50,
    goal_protein_g: Math.round((p.weight_kg * proteinPerKg) / 5) * 5,
    goal_water_ml: Math.round((p.weight_kg * 35) / 250) * 250,
    goal_sleep_h: 8,
  };
}

export const GOAL_LABEL: Record<Answers["goal"], string> = {
  hipertrofia: "Ganhar massa muscular",
  forca: "Ficar mais forte",
  emagrecimento: "Emagrecer preservando a massa muscular",
  saude: "Saúde e condicionamento",
};
