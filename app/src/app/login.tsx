import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from "react-native";
import { Redirect, router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { api, saveConfig, useConfig, type User } from "@/lib/api";
import { Button, C, H1, Icon, Input, P } from "@/components/ui";

export default function LoginScreen() {
  const { config } = useConfig();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!config.url) return <Redirect href="/servidor" />;

  const login = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api<{ token: string; user: User }>("/api/auth/login", { body: { email, password } });
      await saveConfig({ token: r.token });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView style={{ flex: 1, padding: 24, justifyContent: "center", gap: 28 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={{ gap: 10 }}>
          <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" }}>
            <Icon name="barbell" size={28} color={C.onPrimary} />
          </View>
          <H1>Bem-vindo de volta</H1>
          <P muted>Entre para ver seu treino de hoje.</P>
        </View>

        <View style={{ gap: 14 }}>
          <Input label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false}
            keyboardType="email-address" autoComplete="email" placeholder="voce@email.com" />
          <Input label="Senha" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password"
            placeholder="••••••" onSubmitEditing={login} error={error} />
          <Button title={busy ? "Entrando…" : "Entrar"} onPress={login} disabled={busy || !email || !password} />
        </View>

        <View style={{ gap: 16, alignItems: "center" }}>
          <Pressable onPress={() => router.push("/cadastro")} hitSlop={8}>
            <Text style={{ color: C.muted, fontSize: 15 }}>
              Ainda não tem conta? <Text style={{ color: C.text, fontWeight: "700" }}>Criar conta</Text>
            </Text>
          </Pressable>
          <Pressable onPress={() => router.push("/servidor")} hitSlop={8}>
            <Text style={{ color: C.muted, fontSize: 13 }}>Servidor: {config.url.replace(/^https?:\/\//, "")} · trocar</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
