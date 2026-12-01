// Modo sem internet (academia com sinal ruim):
// - send(): tenta enviar; sem conexão, guarda numa fila no celular e envia sozinho quando a conexão volta.
//   Use só em rotas que podem ser repetidas sem duplicar (ex.: /api/logs substitui a mesma série).
// - cachedGet(): guarda a última resposta; sem conexão, devolve a cópia salva.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { api, ApiError } from "./api";

export type Pending = { id: string; path: string; method: string; body: Record<string, unknown>; at: number };
const QUEUE_KEY = "offline-queue";
let queue: Pending[] | null = null;
const listeners = new Set<(q: Pending[]) => void>();

async function getQueue(): Promise<Pending[]> {
  if (!queue) queue = JSON.parse((await AsyncStorage.getItem(QUEUE_KEY)) ?? "[]");
  return queue!;
}
async function setQueue(q: Pending[]) {
  queue = q;
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  listeners.forEach((l) => l(q));
}

const isOffline = (e: unknown) => e instanceof ApiError && e.offline;

/** Envia; sem conexão, entra na fila (substituindo um pedido igual que ainda não foi enviado). */
export async function send<T = unknown>(path: string, body: Record<string, unknown>, opts: { method?: string; key?: string } = {}): Promise<{ queued: boolean; data?: T }> {
  const method = opts.method ?? "POST";
  try {
    return { queued: false, data: await api<T>(path, { method, body, timeoutMs: 8000 }) };
  } catch (e) {
    if (!isOffline(e)) throw e;
    const id = opts.key ?? `${method} ${path} ${Date.now()}`;
    const q = (await getQueue()).filter((p) => p.id !== id);
    await setQueue([...q, { id, path, method, body, at: Date.now() }]);
    return { queued: true };
  }
}

let flushing = false;
/** Envia o que está na fila, na ordem. Para no primeiro erro de conexão; descarta pedidos recusados pelo servidor. */
export async function flush(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const p of [...(await getQueue())]) {
      try {
        await api(p.path, { method: p.method, body: p.body, timeoutMs: 8000, noFallback: false });
        sent++;
      } catch (e) {
        if (isOffline(e)) break;
        console.warn("[offline] pedido recusado, descartado:", p.path, (e as Error).message);
      }
      await setQueue((await getQueue()).filter((x) => x.id !== p.id));
    }
  } finally { flushing = false; }
  return sent;
}

/** Fila atual (atualiza a tela quando muda). */
export function usePending() {
  const [list, setList] = useState<Pending[]>(queue ?? []);
  useEffect(() => {
    listeners.add(setList);
    getQueue().then(setList);
    return () => { listeners.delete(setList); };
  }, []);
  return list;
}

/** Tenta enviar a fila ao abrir o app, ao voltar para ele e a cada 20 s enquanto houver pendências. */
export function useOfflineSync(onSent?: () => void) {
  const pending = usePending();
  const sentRef = useRef(onSent);
  useEffect(() => { sentRef.current = onSent; });
  useEffect(() => {
    const run = () => flush().then((n) => { if (n) sentRef.current?.(); });
    run();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") run(); });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!pending.length) return;
    const t = setInterval(() => flush().then((n) => { if (n) sentRef.current?.(); }), 20000);
    return () => clearInterval(t);
  }, [pending.length]);
  return pending;
}

/** GET com cópia salva: sem conexão devolve a última resposta guardada (offline = true). */
export async function cachedGet<T>(path: string): Promise<{ data: T; offline: boolean }> {
  try {
    const data = await api<T>(path, { timeoutMs: 8000 });
    AsyncStorage.setItem(`cache:${path}`, JSON.stringify(data)).catch(() => {});
    return { data, offline: false };
  } catch (e) {
    if (isOffline(e)) {
      const raw = await AsyncStorage.getItem(`cache:${path}`);
      if (raw) return { data: JSON.parse(raw) as T, offline: true };
    }
    throw e;
  }
}

/** Guarda em segundo plano as próximas respostas (ex.: treinos da semana) para abrir sem internet. */
export function prefetch(paths: string[]) {
  for (const p of paths) api(p, { timeoutMs: 15000 }).then((d) => AsyncStorage.setItem(`cache:${p}`, JSON.stringify(d))).catch(() => {});
}
