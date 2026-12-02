import { useState } from "react";
import { Alert } from "react-native";
import { router } from "expo-router";
import { api, ApiError } from "@/lib/api";
import { Button, Card, Input, P, Screen } from "@/components/ui";

export default function ChangePasswordScreen() {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!current) e.current = "Digite a senha atual.";
    if (password.length < 6) e.password = "Use pelo menos 6 caracteres.";
    else if (password === current) e.password = "A nova senha é igual à atual.";
    if (confirm !== password) e.confirm = "As senhas não são iguais.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await api("/api/me/password", { method: "PUT", body: { current, password } });
      Alert.alert("Senha trocada", "Use a nova senha nos próximos logins. Os outros aparelhos foram desconectados.");
      router.back();
    } catch (err) {
      const field = err instanceof ApiError ? err.field : undefined;
      if (field) setErrors({ [field]: (err as Error).message });
      else Alert.alert("Não deu para trocar", (err as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Card>
        <Input label="Senha atual" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" error={errors.current} />
        <Input label="Nova senha" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password"
          placeholder="Mínimo 6 caracteres" error={errors.password} />
        <Input label="Repita a nova senha" value={confirm} onChangeText={setConfirm} secureTextEntry autoComplete="new-password" error={errors.confirm} />
        <Button title={busy ? "Salvando…" : "Trocar senha"} icon="key-outline" onPress={save} disabled={busy} />
      </Card>
      <P muted style={{ fontSize: 13 }}>Ao trocar, este aparelho continua conectado e os outros precisam entrar de novo.</P>
    </Screen>
  );
}
