// Integração com o app Saúde do iPhone (Apple Health / HealthKit).
// Por ele chegam os dados do Apple Watch e de relógios que sincronizam com o Saúde (Garmin, Polar, Amazfit, Withings…).
// - Lê: peso, passos, calorias ativas, frequência cardíaca em repouso, sono e treinos do relógio.
// - Grava (opcional): os treinos de musculação finalizados aqui e o peso registrado no app.
// Só funciona no app instalado (TestFlight/App Store): no Expo Go o módulo nativo não existe e tudo fica desligado.
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform, TurboModuleRegistry } from "react-native";
import { api, DEMO, isoDate } from "./api";

type HK = typeof import("@kingstinct/react-native-healthkit");
let hk: HK | null | undefined;

/**
 * Carrega o módulo nativo sob demanda. No Expo Go ele não existe: devolve null SEM tentar carregar.
 * (Atenção: não basta try/catch — um require que falha depois da abertura do app vira erro fatal no React Native.)
 */
function load(): HK | null {
  if (hk !== undefined) return hk;
  hk = null;
  if (Platform.OS !== "ios" || DEMO) return hk;
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return hk; // Expo Go
  if (!TurboModuleRegistry.get("NitroModules")) return hk; // módulo nativo ausente
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@kingstinct/react-native-healthkit") as HK;
    if (mod.isHealthDataAvailable()) hk = mod;
  } catch { hk = null; }
  return hk;
}

export const healthAvailable = () => load() != null;

export type HealthPrefs = { connected: boolean; writeWorkouts: boolean; writeWeight: boolean; lastSync: string | null };
const KEY = "health-prefs";
const DEFAULT: HealthPrefs = { connected: false, writeWorkouts: true, writeWeight: true, lastSync: null };

export async function getHealthPrefs(): Promise<HealthPrefs> {
  const raw = await AsyncStorage.getItem(KEY);
  return raw ? { ...DEFAULT, ...JSON.parse(raw) } : DEFAULT;
}
export async function setHealthPrefs(p: Partial<HealthPrefs>) {
  const next = { ...(await getHealthPrefs()), ...p };
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

const READ = [
  "HKQuantityTypeIdentifierBodyMass",
  "HKQuantityTypeIdentifierStepCount",
  "HKQuantityTypeIdentifierActiveEnergyBurned",
  "HKQuantityTypeIdentifierRestingHeartRate",
  "HKCategoryTypeIdentifierSleepAnalysis",
  "HKWorkoutTypeIdentifier",
] as const;
const SHARE = ["HKQuantityTypeIdentifierBodyMass", "HKWorkoutTypeIdentifier"] as const;

/** Pede a permissão do app Saúde (o iOS mostra a tela dele, onde a pessoa escolhe o que liberar). */
export async function connectHealth(): Promise<boolean> {
  const m = load();
  if (!m) return false;
  await m.requestAuthorization({ toRead: [...READ], toShare: [...SHARE] });
  await setHealthPrefs({ connected: true });
  return true;
}

export async function disconnectHealth() {
  // O iOS não deixa o app revogar a permissão: isso é feito em Ajustes > Saúde > Acesso a Dados.
  await setHealthPrefs({ connected: false });
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// Nome em português dos treinos mais comuns do relógio (WorkoutActivityType do HealthKit)
const ACTIVITY: Record<number, string> = {
  13: "Ciclismo", 16: "Elíptico", 20: "Treino funcional", 24: "Caminhada (trilha)", 35: "Remo", 37: "Corrida",
  46: "Natação", 50: "Musculação", 52: "Caminhada", 57: "Yoga", 59: "Core", 63: "HIIT", 73: "Treino misto",
  77: "Dança", 79: "Pilates", 80: "Alongamento",
};

/** Lê os últimos dias do Saúde e manda o resumo para o servidor. */
export async function syncHealth(daysBack = 14): Promise<{ days: number; workouts: number; weights: number; sleep: number } | null> {
  const m = load();
  const prefs = await getHealthPrefs();
  if (!m || !prefs.connected) return null;
  const today = dayStart(new Date());
  const from = addDays(today, -(daysBack - 1));

  // Resumo por dia: passos e calorias ativas (soma) e FC de repouso (média)
  const days = [];
  for (let i = 0; i < daysBack; i++) {
    const start = addDays(from, i), end = addDays(from, i + 1);
    const filter = { date: { startDate: start, endDate: end } };
    const [steps, kcal, hr] = await Promise.all([
      m.queryStatisticsForQuantity("HKQuantityTypeIdentifierStepCount", ["cumulativeSum"], { filter, unit: "count" }).catch(() => null),
      m.queryStatisticsForQuantity("HKQuantityTypeIdentifierActiveEnergyBurned", ["cumulativeSum"], { filter, unit: "kcal" }).catch(() => null),
      m.queryStatisticsForQuantity("HKQuantityTypeIdentifierRestingHeartRate", ["discreteAverage"], { filter, unit: "count/min" }).catch(() => null),
    ]);
    days.push({
      date: isoDate(start),
      steps: steps?.sumQuantity?.quantity ?? null,
      active_kcal: kcal?.sumQuantity?.quantity ?? null,
      resting_hr: hr?.averageQuantity?.quantity ?? null,
      sleep_h: null as number | null,
    });
  }

  // Sono: soma dos períodos "dormindo" (core, profundo, REM ou não especificado); conta no dia em que acordou
  const sleep = await m.queryCategorySamples("HKCategoryTypeIdentifierSleepAnalysis", {
    limit: 0, filter: { date: { startDate: addDays(from, -1), endDate: addDays(today, 1) } },
  }).catch(() => []);
  const ASLEEP = new Set([1, 3, 4, 5]);
  const sleepByDay = new Map<string, number>();
  for (const s of sleep) {
    if (!ASLEEP.has(Number(s.value))) continue;
    const key = isoDate(new Date(s.endDate));
    sleepByDay.set(key, (sleepByDay.get(key) ?? 0) + (new Date(s.endDate).getTime() - new Date(s.startDate).getTime()) / 3_600_000);
  }
  for (const d of days) if (sleepByDay.has(d.date)) d.sleep_h = Math.round(sleepByDay.get(d.date)! * 10) / 10;

  // Treinos do relógio/Saúde (ignora os que este app gravou, para não contar duas vezes)
  const proxies = await m.queryWorkoutSamples({ limit: 100, ascending: false, filter: { date: { startDate: from, endDate: addDays(today, 1) } } }).catch(() => []);
  const workouts = [];
  for (const p of proxies) {
    const w = p.toJSON();
    const meta = (w.metadata ?? {}) as Record<string, unknown>;
    if (meta.TreinoApp === "1") continue;
    workouts.push({
      uuid: w.uuid,
      date: isoDate(new Date(w.startDate)),
      activity: ACTIVITY[Number(w.workoutActivityType)] ?? "Treino",
      duration_min: Math.round((new Date(w.endDate).getTime() - new Date(w.startDate).getTime()) / 6000) / 10,
      kcal: w.totalEnergyBurned?.quantity != null ? Math.round(w.totalEnergyBurned.quantity) : null,
      source: w.sourceRevision?.source?.name ?? null,
    });
  }

  // Peso (balanças inteligentes, Apple Watch, outros apps): último de cada dia
  const weights = await m.queryQuantitySamples("HKQuantityTypeIdentifierBodyMass", {
    limit: 0, unit: "kg", filter: { date: { startDate: from, endDate: addDays(today, 1) } },
  }).catch(() => []);
  const byDay = new Map<string, number>();
  for (const w of [...weights].sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime()))
    byDay.set(isoDate(new Date(w.startDate)), w.quantity);

  const r = await api<{ days: number; workouts: number; weights: number; sleep: number }>("/api/health/sync", {
    body: { days, workouts, weights: [...byDay].map(([date, kg]) => ({ date, kg })) },
  });
  await setHealthPrefs({ lastSync: new Date().toISOString() });
  return r;
}

/** Grava no Saúde o treino de musculação finalizado (conta nos anéis do Apple Watch). */
export async function saveWorkoutToHealth(start: Date, end: Date, title: string) {
  const m = load();
  const prefs = await getHealthPrefs();
  if (!m || !prefs.connected || !prefs.writeWorkouts) return false;
  if (!(end.getTime() - start.getTime() >= 5 * 60_000)) return false; // menos de 5 min: não grava
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  // Estimativa conservadora para musculação (~5 kcal/min); se usou o relógio no treino, o relógio mede melhor
  await m.saveWorkoutSample(m.WorkoutActivityType.traditionalStrengthTraining, [], start, end,
    { energyBurned: Math.round(minutes * 5) }, { TreinoApp: "1", HKWorkoutBrandName: title });
  return true;
}

/** Grava o peso registrado no app também no Saúde. */
export async function saveWeightToHealth(kg: number) {
  const m = load();
  const prefs = await getHealthPrefs();
  if (!m || !prefs.connected || !prefs.writeWeight) return false;
  const now = new Date();
  await m.saveQuantitySample("HKQuantityTypeIdentifierBodyMass", "kg", kg, now, now, { TreinoApp: "1" });
  return true;
}
