// Backup automático diário: cópia consistente do banco (SQLite backup API) + fotos novas, numa pasta
// sincronizada na nuvem (ex.: OneDrive). Configure BACKUP_DIR no .env. Mantém os últimos KEEP backups do banco.
import fs from "node:fs";
import path from "node:path";
import { db, UPLOAD_DIR, today } from "./db.js";
import { log } from "./logger.js";

const KEEP = 30;
let running = false;
let last: { at: string; ok: boolean; message: string } | null = null;

export function backupDir() {
  return process.env.BACKUP_DIR?.trim() || "";
}

export function backupStatus() {
  const dir = backupDir();
  if (!dir) return { configured: false, dir: "", last: null, files: 0 };
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^treino-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort() : [];
  return { configured: true, dir, last: last ?? (files.length ? { at: files.at(-1)!.slice(7, 17), ok: true, message: "ok" } : null), files: files.length };
}

export async function runBackup(): Promise<void> {
  const dir = backupDir();
  if (!dir || running) return;
  running = true;
  try {
    fs.mkdirSync(path.join(dir, "photos"), { recursive: true });
    const file = path.join(dir, `treino-${today()}.db`);
    const tmp = `${file}.${process.pid}.tmp`;
    await db.backup(tmp);
    // O OneDrive pode estar sincronizando o arquivo: tenta de novo algumas vezes
    for (let i = 1; ; i++) {
      try { fs.rmSync(file, { force: true }); fs.renameSync(tmp, file); break; }
      catch (e) {
        if (i >= 5 || !["EBUSY", "EPERM", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "")) { fs.rmSync(tmp, { force: true }); throw e; }
        await new Promise((r) => setTimeout(r, 2000 * i));
      }
    }

    // Fotos: copia só as que ainda não estão no backup
    let copied = 0;
    if (fs.existsSync(UPLOAD_DIR)) {
      for (const f of fs.readdirSync(UPLOAD_DIR)) {
        const dst = path.join(dir, "photos", f);
        if (!fs.existsSync(dst)) { fs.copyFileSync(path.join(UPLOAD_DIR, f), dst); copied++; }
      }
    }

    // Mantém os últimos KEEP dias do banco
    const old = fs.readdirSync(dir).filter((f) => /^treino-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -KEEP);
    for (const f of old) fs.rmSync(path.join(dir, f), { force: true });

    last = { at: today(), ok: true, message: `banco + ${copied} foto(s) nova(s)` };
    log.info(`💾 Backup feito em ${dir} (${last.message})`);
  } catch (e) {
    last = { at: today(), ok: false, message: (e as Error).message };
    log.error(`💾 Backup falhou: ${(e as Error).message}`);
  } finally { running = false; }
}

/** Faz o backup do dia se ainda não existe (1 min depois de ligar e depois a cada hora). */
export function scheduleBackups() {
  const dir = backupDir();
  if (!dir) { log.info("💾 Sem BACKUP_DIR no .env: backup automático desligado"); return; }
  const check = () => {
    if (!fs.existsSync(path.join(dir, `treino-${today()}.db`))) void runBackup();
  };
  setTimeout(check, 60_000);
  setInterval(check, 60 * 60_000);
}
