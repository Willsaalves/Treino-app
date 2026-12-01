// Notificações locais (funcionam no Expo Go): fim do descanso entre séries e lembrete semanal das fotos.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef } from "react";
import * as Haptics from "expo-haptics";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

// Com o app aberto também mostra o aviso e toca o som (é o "bip" do fim do descanso)
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

let permission: boolean | null = null;
export async function ensurePermission(): Promise<boolean> {
  if (permission != null) return permission;
  const cur = await Notifications.getPermissionsAsync();
  permission = cur.granted || (cur.canAskAgain && (await Notifications.requestPermissionsAsync()).granted);
  if (Platform.OS === "android") {
    // AndroidImportance é exportado (via export *), mas o plugin de imports do ESLint não enxerga
    // eslint-disable-next-line import/namespace
    await Notifications.setNotificationChannelAsync("default", { name: "Treino", importance: Notifications.AndroidImportance.HIGH, sound: "default" });
  }
  return permission;
}

// ---------------- Descanso entre séries ----------------
let restId: string | null = null;

/** Agenda o aviso de fim do descanso (com som), mesmo com o app em segundo plano ou a tela bloqueada. */
export async function scheduleRestEnd(seconds: number) {
  await cancelRestEnd();
  if (seconds < 1 || !(await ensurePermission())) return;
  restId = await Notifications.scheduleNotificationAsync({
    content: { title: "Descanso acabou", body: "Hora da próxima série 💪", sound: "default" },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: Math.round(seconds), repeats: false },
  });
}

export async function cancelRestEnd() {
  if (!restId) return;
  const id = restId;
  restId = null;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
}

/** Vibração quando o descanso termina com o app aberto (o som vem da notificação). */
export function restEndHaptics() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {}), 350);
}

// ---------------- Lembrete semanal das fotos ----------------
export type PhotoReminder = { enabled: boolean; weekday: number; hour: number; minute: number }; // weekday: 1=domingo ... 7=sábado
export const DEFAULT_REMINDER: PhotoReminder = { enabled: false, weekday: 1, hour: 7, minute: 30 };
const KEY = "photo-reminder";

export async function loadPhotoReminder(): Promise<PhotoReminder> {
  const raw = await AsyncStorage.getItem(KEY);
  return raw ? { ...DEFAULT_REMINDER, ...JSON.parse(raw) } : DEFAULT_REMINDER;
}

/** Salva e (re)agenda o lembrete semanal. Retorna false se o usuário negar as notificações. */
export async function savePhotoReminder(r: PhotoReminder): Promise<boolean> {
  const old = await loadPhotoReminder() as PhotoReminder & { id?: string };
  if (old.id) await Notifications.cancelScheduledNotificationAsync(old.id).catch(() => {});
  let id: string | undefined;
  if (r.enabled) {
    if (!(await ensurePermission())) return false;
    id = await Notifications.scheduleNotificationAsync({
      content: {
        title: "📸 Fotos da semana",
        body: "Agora é a melhor hora: em jejum, logo após acordar e ir ao banheiro. Mesmo lugar e mesma luz. Depois peça a análise da IA na aba Evolução.",
        sound: "default",
        data: { url: "/evolucao" },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: r.weekday, hour: r.hour, minute: r.minute },
    });
  }
  await AsyncStorage.setItem(KEY, JSON.stringify({ ...r, id }));
  return true;
}

// ---------------- Outros lembretes: pesagem, água e relatório semanal ----------------
// weekday: 1=domingo ... 7=sábado (padrão do iOS)
export type Reminders = {
  weigh: { enabled: boolean; weekdays: number[]; hour: number; minute: number };
  water: { enabled: boolean; hours: number[] };
  report: { enabled: boolean; weekday: number; hour: number; minute: number };
};
export const DEFAULT_REMINDERS: Reminders = {
  weigh: { enabled: false, weekdays: [2, 4, 6], hour: 7, minute: 15 },
  water: { enabled: false, hours: [10, 13, 16, 19] },
  report: { enabled: false, weekday: 1, hour: 20, minute: 0 },
};
const REM_KEY = "reminders";

export async function loadReminders(): Promise<Reminders> {
  const raw = await AsyncStorage.getItem(REM_KEY);
  const saved = raw ? JSON.parse(raw) : {};
  return {
    weigh: { ...DEFAULT_REMINDERS.weigh, ...saved.weigh },
    water: { ...DEFAULT_REMINDERS.water, ...saved.water },
    report: { ...DEFAULT_REMINDERS.report, ...saved.report },
  };
}

const T = Notifications.SchedulableTriggerInputTypes;

/** Salva e reagenda todos os lembretes. Retorna false se as notificações estiverem bloqueadas. */
export async function saveReminders(r: Reminders): Promise<boolean> {
  const old = JSON.parse((await AsyncStorage.getItem(REM_KEY)) ?? "{}") as { ids?: string[] };
  for (const id of old.ids ?? []) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  const any = r.weigh.enabled || r.water.enabled || r.report.enabled;
  if (any && !(await ensurePermission())) {
    await AsyncStorage.setItem(REM_KEY, JSON.stringify({ ...r, weigh: { ...r.weigh, enabled: false }, water: { ...r.water, enabled: false }, report: { ...r.report, enabled: false }, ids: [] }));
    return false;
  }
  const ids: string[] = [];
  const add = async (content: Notifications.NotificationContentInput, trigger: Notifications.NotificationTriggerInput) =>
    ids.push(await Notifications.scheduleNotificationAsync({ content: { sound: "default", ...content }, trigger }));

  if (r.weigh.enabled)
    for (const weekday of r.weigh.weekdays)
      await add({ title: "⚖️ Hora de se pesar", body: "Em jejum, depois do banheiro, antes de comer. Registre na aba Evolução.", data: { url: "/evolucao" } },
        { type: T.WEEKLY, weekday, hour: r.weigh.hour, minute: r.weigh.minute });
  if (r.water.enabled)
    for (const hour of r.water.hours)
      await add({ title: "💧 Água", body: "Bebe um copo agora e marca na aba Dieta.", data: { url: "/dieta" } }, { type: T.DAILY, hour, minute: 0 });
  if (r.report.enabled)
    await add({ title: "📊 Relatório da semana", body: "Veja como foi sua semana e as 3 prioridades para a próxima.", data: { url: "/relatorio" } },
      { type: T.WEEKLY, weekday: r.report.weekday, hour: r.report.hour, minute: r.report.minute });

  await AsyncStorage.setItem(REM_KEY, JSON.stringify({ ...r, ids }));
  return true;
}

/** Tocar numa notificação abre a tela certa (data.url). Cada notificação abre uma vez só. */
const handled = new Set<string>();
export function useNotificationRouting(enabled: boolean, go: (url: string) => void) {
  const last = Notifications.useLastNotificationResponse();
  const goRef = useRef(go);
  useEffect(() => { goRef.current = go; });
  useEffect(() => {
    if (!enabled || !last) return;
    const id = last.notification.request.identifier + last.notification.date;
    if (handled.has(id)) return;
    handled.add(id);
    const url = last.notification.request.content.data?.url;
    if (typeof url === "string") goRef.current(url);
  }, [enabled, last]);
}
