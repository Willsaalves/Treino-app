import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { C } from "@/components/ui";
import { useConfig } from "@/lib/api";
import { useNotificationRouting } from "@/lib/notify";

export default function RootLayout() {
  const { ready, config } = useConfig();
  // Tocar num lembrete (fotos, pesagem, água, relatório) abre a tela dele
  useNotificationRouting(ready && !!config.url && !!config.token, (url) => setTimeout(() => router.push(url as never), 300));
  if (!ready) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  const loggedIn = !!config.url && !!config.token;

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: C.bg },
          headerTintColor: C.text,
          headerTitleStyle: { fontWeight: "700" },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: C.bg },
        }}
      >
        <Stack.Protected guard={loggedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="exercise/[id]" options={{ title: "" }} />
          <Stack.Screen name="divisao/index" options={{ title: "Minha divisão" }} />
          <Stack.Screen name="divisao/[weekday]" options={{ title: "Editar treino" }} />
          <Stack.Screen name="montar-treino" options={{ title: "Montar treino" }} />
          <Stack.Screen name="dieta-editar" options={{ title: "Plano alimentar" }} />
          <Stack.Screen name="perfil" options={{ title: "Perfil" }} />
          <Stack.Screen name="historico" options={{ title: "Histórico de treinos" }} />
          <Stack.Screen name="relatorio" options={{ title: "Relatório da semana" }} />
          <Stack.Screen name="lembretes" options={{ title: "Lembretes" }} />
          <Stack.Screen name="excluir-conta" options={{ title: "Excluir conta" }} />
          <Stack.Screen name="trocar-senha" options={{ title: "Trocar senha" }} />
          <Stack.Screen name="saude" options={{ title: "App Saúde e relógio" }} />
        </Stack.Protected>
        <Stack.Protected guard={!loggedIn}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
          <Stack.Screen name="cadastro" options={{ title: "" }} />
        </Stack.Protected>
        <Stack.Screen name="servidor" options={{ title: "Servidor" }} />
        <Stack.Screen name="privacidade" options={{ title: "Privacidade" }} />
      </Stack>
    </>
  );
}
