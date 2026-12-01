import { useState } from "react";
import { Alert, Text } from "react-native";
import { api, saveConfig } from "@/lib/api";
import { Button, C, Card, H2, Icon, Input, P, Row, Screen } from "@/components/ui";

export default function DeleteAccountScreen() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = () => Alert.alert(
    "Excluir sua conta?",
    "Isso apaga para sempre seus treinos, medidas, fotos, dieta, conversas e análises. Não dá para desfazer.",
    [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Excluir tudo", style: "destructive", onPress: async () => {
          setBusy(true); setError(null);
          try {
            await api("/api/me", { method: "DELETE", body: { password } });
            await saveConfig({ token: "" }); // volta para a tela de login
            Alert.alert("Conta excluída", "Seus dados foram apagados do servidor. As cópias de segurança somem em até 30 dias.");
          } catch (e) { setError((e as Error).message); }
          finally { setBusy(false); }
        },
      },
    ],
  );

  return (
    <Screen>
      <Card>
        <Row>
          <Icon name="warning-outline" size={22} color={C.danger} />
          <H2 style={{ flex: 1 }}>Excluir conta e dados</H2>
        </Row>
        <P>Ao excluir, apagamos do servidor na hora:</P>
        {["Conta, perfil e metas", "Divisão, séries e histórico de treinos", "Peso, cintura e fotos de evolução",
          "Plano alimentar, refeições, água e sono", "Conversas com o Coach, análises e relatórios da IA"].map((t) => (
          <Text key={t} style={{ color: C.text, fontSize: 15 }}>•  {t}</Text>
        ))}
        <P muted style={{ fontSize: 13 }}>As cópias de segurança são substituídas automaticamente e somem em até 30 dias.</P>
      </Card>
      <Card>
        <Input label="Confirme com sua senha" value={password} onChangeText={(t) => { setPassword(t); setError(null); }}
          secureTextEntry autoComplete="current-password" error={error} />
        <Button title={busy ? "Excluindo…" : "Excluir minha conta"} icon="trash-outline" variant="danger" onPress={remove} disabled={busy || !password} />
      </Card>
    </Screen>
  );
}
