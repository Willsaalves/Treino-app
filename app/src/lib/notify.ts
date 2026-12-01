// Notificações locais (funcionam no Expo Go): fim do descanso entre séries e lembrete semanal das fotos.
import AsyncStorage from "@react-native-async-storage/async-storage";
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
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: r.weekday, hour: r.hour, minute: r.minute },
    });
  }
  await AsyncStorage.setItem(KEY, JSON.stringify({ ...r, id }));
  return true;
}
