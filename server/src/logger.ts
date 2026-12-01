// Log do servidor: escreve no console e em data/logs/server-AAAA-MM-DD.log (um arquivo por dia, guarda 14 dias).
import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";

const LOG_DIR = path.join(process.env.DATA_DIR ?? path.resolve("data"), "logs");
const KEEP_DAYS = 14;
fs.mkdirSync(LOG_DIR, { recursive: true });

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (d: Date) => `${localDay(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

export const LOG_FILE = () => path.join(LOG_DIR, `server-${localDay(new Date())}.log`);

function cleanup() {
  const limit = Date.now() - KEEP_DAYS * 86_400_000;
  for (const f of fs.readdirSync(LOG_DIR)) {
    const file = path.join(LOG_DIR, f);
    try { if (fs.statSync(file).mtimeMs < limit) fs.unlinkSync(file); } catch { /* ignora */ }
  }
}
cleanup();
setInterval(cleanup, 86_400_000).unref();

function fmt(v: unknown): string {
  if (v instanceof Error) return v.stack ?? `${v.name}: ${v.message}`;
  if (typeof v === "string") return v;
  try { return JSON.stringify(v); } catch { return String(v); }
}

function write(level: "INFO" | "WARN" | "ERROR", parts: unknown[]) {
  const line = `[${stamp(new Date())}] ${level} ${parts.map(fmt).join(" ")}`;
  (level === "ERROR" ? console.error : level === "WARN" ? console.warn : console.log)(line);
  try { fs.appendFileSync(LOG_FILE(), line + "\n"); } catch { /* disco cheio etc.: não derruba o servidor */ }
}

export const log = {
  info: (...p: unknown[]) => write("INFO", p),
  warn: (...p: unknown[]) => write("WARN", p),
  error: (...p: unknown[]) => write("ERROR", p),
};

// Tira senhas, tokens e fotos em base64 do corpo antes de logar
const SECRET = /pass|senha|token|image_base64|authorization/i;
function safeBody(body: unknown): unknown {
  if (!body || typeof body !== "object") return body;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body as Record<string, unknown>))
    out[k] = SECRET.test(k) ? "[omitido]" : typeof v === "string" && v.length > 300 ? v.slice(0, 300) + "…" : v;
  return out;
}

/** Uma linha por requisição: método, caminho, status, tempo e usuário. Em erro (>= 400) inclui query e corpo. */
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const start = process.hrtime.bigint();
  const json = res.json.bind(res);
  res.json = (body: any) => { if (res.statusCode >= 400 && body?.error) res.locals.errorMsg = String(body.error); return json(body); };
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const user = req.userId ? ` user=${req.userId}` : "";
    const msg = `${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(0)}ms${user} ip=${req.ip}`;
    if (res.statusCode >= 500) log.error(msg, res.locals.errorMsg ?? "", "body=", safeBody(req.body), res.locals.error ? `\n${fmt(res.locals.error)}` : "");
    else if (res.statusCode >= 400) log.warn(msg, Object.keys(req.query).length ? { query: req.query } : "", res.locals.errorMsg ?? "");
    else log.info(msg);
  });
  next();
}

// Erro fora de rota: registra e encerra (o processo fica em estado incerto); o tsx watch / a tarefa religa.
process.on("uncaughtException", (err) => { log.error("uncaughtException:", err); process.exit(1); });
process.on("unhandledRejection", (err) => { log.error("unhandledRejection:", err); });
