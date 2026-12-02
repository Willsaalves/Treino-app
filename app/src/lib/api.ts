import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import Constants from "expo-constants";
import { mockApi } from "@/demo/mock";

/** Build de demonstração (preview web): tudo simulado no próprio app, sem servidor e sem login. */
export const DEMO = process.env.EXPO_PUBLIC_DEMO === "1";

// ---------------- Servidor e sessão ----------------
// url = endereço do servidor; token = sessão do usuário logado (vazio = deslogado)
type Config = { url: string; token: string };
let config: Config = { url: "", token: "" };
let loaded = false;
const listeners = new Set<(c: Config) => void>();

export async function loadConfig(): Promise<Config> {
  if (DEMO) { config = { url: "demo", token: "demo" }; loaded = true; return config; }
  if (!loaded) {
    const raw = await AsyncStorage.getItem("server-config");
    if (raw) config = JSON.parse(raw);
    loaded = true;
    // Endereço salvo de um túnel temporário (iniciar.bat antigo) não volta a funcionar: usa o endereço fixo publicado
    const fixed = process.env.EXPO_PUBLIC_SERVER_URL ? normalizeUrl(process.env.EXPO_PUBLIC_SERVER_URL) : "";
    if (fixed && config.url !== fixed && /\.on\.expo\.app|\.trycloudflare\.com|\.exp\.direct/i.test(config.url)) {
      config = { ...config, url: fixed };
      await AsyncStorage.setItem("server-config", JSON.stringify(config));
    }
  }
  return config;
}

/** Completa o endereço digitado: "192.168.15.3" -> "http://192.168.15.3:3333". */
export function normalizeUrl(raw: string): string {
  let u = raw.trim().replace(/\s+/g, "").replace(/\/+$/, "");
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) u = "http://" + u;
  if (!/^https?:\/\/[^/]+:\d+/i.test(u) && /^http:/i.test(u)) u = u.replace(/^(http:\/\/[^/]+)/i, "$1:3333");
  return u;
}

/** No Expo Go, o PC que serve o app (Metro) é o mesmo que roda o servidor: usa o IP dele como sugestão. */
export function suggestedUrl(): string {
  // App publicado (publicar-app.bat) já vem com o endereço fixo do servidor (ngrok)
  const fixed = process.env.EXPO_PUBLIC_SERVER_URL;
  if (fixed) return normalizeUrl(fixed);
  if (!__DEV__) return "";
  const host = (Constants.expoConfig?.hostUri ?? "").split(":")[0];
  if (!host || host === "localhost") return "";
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return `http://${host}:3333`;
  // Modo internet (expo start --tunnel, Wi-Fi ou 4G/5G): o Metro repassa /treino-servidor para o servidor (metro.config.js)
  return `https://${host}/treino-servidor`;
}

export async function saveConfig(next: Partial<Config>) {
  const merged = { ...config, ...next };
  config = { url: normalizeUrl(merged.url), token: merged.token.trim() };
  await AsyncStorage.setItem("server-config", JSON.stringify(config));
  listeners.forEach((l) => l(config));
}

export function useConfig() {
  const [state, setState] = useState<{ ready: boolean; config: Config }>({ ready: loaded, config });
  useEffect(() => {
    const l = (c: Config) => setState({ ready: true, config: c });
    listeners.add(l);
    loadConfig().then(l);
    return () => { listeners.delete(l); };
  }, []);
  return state;
}

// ---------------- Cliente HTTP ----------------
export class ApiError extends Error {
  constructor(message: string, public field?: string, public offline = false) { super(message); }
}

export async function api<T = unknown>(
  path: string,
  opts: { method?: string; body?: unknown; form?: FormData; timeoutMs?: number; noFallback?: boolean } = {},
): Promise<T> {
  if (DEMO) {
    try { return (await mockApi(path, opts)) as T; } catch (e) { throw new ApiError((e as Error).message); }
  }
  try {
    return await request<T>(path, opts);
  } catch (e) {
    // O IP do PC mudou (DHCP)? No Expo Go sabemos o IP atual do PC: se o servidor responder nele, troca e repete.
    if (opts.noFallback || !(e instanceof ApiError) || !e.offline) throw e;
    // Timeout num POST/PUT/DELETE pode ter chegado ao servidor: não repete para não duplicar
    const isGet = (opts.method ?? (opts.body !== undefined || opts.form ? "POST" : "GET")) === "GET";
    if (!isGet && e.message.startsWith("Servidor não respondeu")) throw e;
    const alt = suggestedUrl();
    if (!alt || alt === config.url) throw e;
    try { await request("/api/health", { timeoutMs: 4000 }, alt); } catch { throw e; }
    await saveConfig({ url: alt });
    return request<T>(path, opts);
  }
}

async function request<T>(
  path: string,
  opts: { method?: string; body?: unknown; form?: FormData; timeoutMs?: number },
  urlOverride?: string,
): Promise<T> {
  const cfg = await loadConfig();
  const url = urlOverride ?? cfg.url;
  const token = cfg.token;
  if (!url) throw new ApiError("Configure o endereço do servidor.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15000);
  try {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    headers["ngrok-skip-browser-warning"] = "1"; // ngrok grátis: evita a página de aviso
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(url + path, {
      method: opts.method ?? (opts.body !== undefined || opts.form ? "POST" : "GET"),
      headers,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    // Sessão inválida: volta para o login
    // Senha errada ao trocar a senha ou excluir a conta não é sessão expirada: não desloga
    const passwordCheck = path === "/api/me/password" || (path === "/api/me" && opts.method === "DELETE");
    if (res.status === 401 && token && !path.startsWith("/api/auth/") && !passwordCheck) await saveConfig({ token: "" });
    // 502/503/504 = o caminho até o servidor caiu (túnel fora do ar): trata como sem conexão para tentar o endereço fixo
    if ([502, 503, 504].includes(res.status))
      throw new ApiError(`Servidor fora do ar (${url}, erro ${res.status}). O PC está ligado com o servidor rodando?`, undefined, true);
    if (!res.ok) throw new ApiError((data as { error?: string }).error ?? `Erro ${res.status}`, (data as { field?: string }).field);
    return data as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const err = e as Error;
    if (err.name === "AbortError") throw new ApiError(`Servidor não respondeu (${url}). O PC está ligado e o Tailscale conectado?`, undefined, true);
    // Só falha de rede vira "sem conexão"; outros erros mostram a mensagem real (ajuda a achar o problema)
    if (err instanceof TypeError || /network|fetch|connect/i.test(err.message ?? ""))
      throw new ApiError(`Sem conexão com o servidor (${url}). Confira o endereço e se o PC está ligado.`, undefined, true);
    throw new ApiError(`Erro ao enviar: ${err.message ?? String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}

export function photoSource(filename: string) {
  if (DEMO) return { uri: filename };
  return { uri: `${config.url}/photos/${filename}`, headers: { "ngrok-skip-browser-warning": "1", ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}) } };
}

/** Endereço completo de uma imagem de exercício (caminho vindo da API). */
export function mediaUrl(path: string) {
  return `${config.url}${path}`;
}

export async function logout() {
  try { await api("/api/auth/logout", { method: "POST" }); } catch { /* sem servidor: sai mesmo assim */ }
  await saveConfig({ token: "" });
}

// ---------------- Datas ----------------
export function isoDate(d = new Date()) {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}
export function addDays(date: string, n: number) {
  const d = new Date(date + "T12:00:00");
  d.setDate(d.getDate() + n);
  return isoDate(d);
}
const WD = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export function prettyDate(date: string) {
  const d = new Date(date + "T12:00:00");
  const t = isoDate();
  const label = date === t ? "Hoje" : date === addDays(t, -1) ? "Ontem" : date === addDays(t, 1) ? "Amanhã" : WD[d.getDay()];
  return `${label}, ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export const WEEKDAYS = ["", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

// ---------------- Tipos da API ----------------
export type Suggestion = { weight: number | null; reps: number; reason: string; last: { date: string; sets: { weight: number; reps: number }[] } | null };
export type LoggedSet = { id: number; set_number: number; weight: number; reps: number; rir?: number | null; pending?: boolean };
export type WorkoutItem = {
  id: number; exercise_id: string; name: string; muscle: string; sets: number; rep_min: number; rep_max: number;
  notes: string | null; rest_sec: number | null; images: string[]; suggestion: Suggestion; logged: LoggedSet[];
};
export type Session = { name: string; done: string[]; total: number; finished_at: string };
export type Workout = { date: string; weekday: number; rest: boolean; name?: string; items: WorkoutItem[]; session: Session | null };
export type Exercise = {
  id: string; name: string; muscle: string; equipment: string; kind: "compound" | "isolation"; execution: string; mistakes: string;
  substitutes: string[]; images: string[]; video_id: string | null; video_url: string;
};
export type ExerciseDetail = Exercise & {
  substitutesInfo: { id: string; name: string; equipment: string; images: string[] }[];
  history: { date: string; top_weight: number; best_reps: number; sets: number; e1rm: number }[];
};
export type Day = { id: number; weekday: number; name: string; items: { id: number; exercise_id: string; name: string; muscle: string; sets: number; rep_min: number; rep_max: number; notes: string | null; images: string[] }[] };
export type Meal = { id: number; time: string; name: string; items: string[]; protein_g: number; kcal: number; done?: boolean };
export type Diet = {
  date: string; meals: Meal[]; foods: FoodLog[];
  daily: { water_ml: number; creatine: number; sleep_h: number | null; extra_protein_g: number; extra_kcal: number };
  totals: { protein_g: number; kcal: number; carbs_g: number; fat_g: number };
  goals: { kcal: number; protein_g: number; water_ml: number; sleep_h: number };
};
export type Progress = {
  metrics: { id: number; date: string; weight: number | null; waist: number | null }[];
  weekly: { week: string; avg_weight: number | null; weigh_ins: number; waist: number | null }[];
  photos: { id: number; date: string; pose: string; filename: string }[];
};
export type HistoryDay = {
  date: string; name: string; finished: boolean; done: number; total: number; sets: number; volume: number;
  exercises: { exercise_id: string; name: string; muscle: string; sets: { weight: number; reps: number }[]; pr: boolean }[];
};
export type WeeklyReport = { id: number; week: string; content: string; created_at: string };
export type Status = {
  backup: { configured: boolean; dir: string; last: { at: string; ok: boolean; message: string } | null; files: number };
  ai: { month: string; total: number; by_feature: { feature: string; calls: number; cost: number }[] };
};
export type PhotoAnalysis = { id: number; date: string; content: string; created_at: string };
export type CoachProposal = {
  id: number; status: "pending" | "applied" | "discarded" | "undone"; can_undo: boolean; title: string; summary: string;
  days: { weekday: number; name: string; items: { exercise_id: string; name: string; muscle: string; sets: number; rep_min: number; rep_max: number; rest_sec?: number }[] }[];
  remove: number[];
};
export type CoachMsg = { id: number; role: "user" | "assistant"; content: string; created_at: string; proposal?: CoachProposal | null };
export type User = { id: number; name: string; email: string; sex: "m" | "f"; age: number; height_cm: number };
export type Me = { user: User; settings: Record<string, string>; answers: Record<string, unknown> | null; weight_kg: number | null };
export type FoodItem = { name: string; amount: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number };
export type FoodEstimate = { items: FoodItem[]; totals: { kcal: number; protein_g: number; carbs_g: number; fat_g: number }; notes: string };
export type FoodLog = { id: number; description: string; items: FoodItem[]; kcal: number; protein_g: number; carbs_g: number; fat_g: number; source: "manual" | "texto" | "foto" };
