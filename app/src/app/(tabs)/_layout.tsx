import { router } from "expo-router";
import { Tabs } from "expo-router/tabs";
import { useEffect } from "react";
import { AppState } from "react-native";
import { getHealthPrefs, healthAvailable, syncHealth } from "@/lib/health";
import { C, Icon, IconButton, type IconName } from "@/components/ui";

const icon = (name: IconName, active: IconName) => {
  const TabIcon = ({ focused }: { focused: boolean }) => <Icon name={focused ? active : name} size={23} color={focused ? C.text : C.muted} />;
  return TabIcon;
};

/** Sincroniza com o app Saúde ao abrir/voltar para o app (no máximo a cada 30 min). */
function useHealthAutoSync() {
  useEffect(() => {
    if (!healthAvailable()) return;
    const run = async () => {
      const p = await getHealthPrefs();
      if (p.connected && (!p.lastSync || Date.now() - new Date(p.lastSync).getTime() > 30 * 60_000)) syncHealth().catch(() => {});
    };
    run();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") run(); });
    return () => sub.remove();
  }, []);
}

export default function TabsLayout() {
  useHealthAutoSync();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: C.bg },
        headerTintColor: C.text,
        headerTitleStyle: { fontWeight: "800", fontSize: 20 },
        headerTitleAlign: "left",
        headerShadowVisible: false,
        tabBarStyle: { backgroundColor: C.card, borderTopColor: C.border, borderTopWidth: 0.5 },
        tabBarActiveTintColor: C.text,
        tabBarInactiveTintColor: C.muted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        sceneStyle: { backgroundColor: C.bg },
        headerRight: () => <IconButton name="person-circle-outline" size={28} onPress={() => router.push("/perfil")} style={{ marginRight: 12 }} />,
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Treino", tabBarIcon: icon("barbell-outline", "barbell") }} />
      <Tabs.Screen name="exercicios" options={{ title: "Exercícios", tabBarIcon: icon("grid-outline", "grid") }} />
      <Tabs.Screen name="dieta" options={{ title: "Dieta", tabBarIcon: icon("restaurant-outline", "restaurant") }} />
      <Tabs.Screen name="evolucao" options={{ title: "Evolução", tabBarIcon: icon("stats-chart-outline", "stats-chart") }} />
      <Tabs.Screen name="coach" options={{ title: "Coach", tabBarIcon: icon("chatbubble-ellipses-outline", "chatbubble-ellipses") }} />
    </Tabs>
  );
}
