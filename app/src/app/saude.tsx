import { useCallback, useEffect, useState } from "react";
import { Alert, Linking, Switch, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { api } from "@/lib/api";
import { connectHealth, disconnectHealth, getHealthPrefs, healthAvailable, setHealthPrefs, syncHealth, type HealthPrefs } from "@/lib/health";
import { Button, C, Card, Empty, H2, Icon, ListRow, Loading, P, Row, Screen } from "@/components/ui";

type Summary = {
  synced_at: string | null;
  days: { date: string; steps: number | null; active_kcal: number | null; resting_hr: number | null; sleep_h: number | null }[];
  workouts: { uuid: string; date: string; activity: string; duration_min: number; kcal: number | null; source: string | null }[];
};
const fmtDate = (d: string) => d.split("-").reverse().slice(0, 2).join("/");
const n = (v: number | null | undefined) => (v == null ? "—" : Math.round(v).toLocaleString("pt-BR"));

export default function HealthScreen() {
  const available = healthAvailable();
  const [prefs, setPrefs] = useState<HealthPrefs | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { getHealthPrefs().then(setPrefs); }, []);
  const loadSummary = useCallback(() => { api<Summary>("/api/health/summary").then(setSum).catch(() => {}); }, []);
  useFocusEffect(useCallback(() => { loadSummary(); }, [loadSummary]));

  const sync = async () => {
    setBusy(true);
    try {
      const r = await syncHealth();
      if (r) Alert.alert("Sincronizado", `${r.days} dias, ${r.workouts} treino(s) do relógio, ${r.weights} peso(s) novo(s) e ${r.sleep} noite(s) de sono.`);
      setPrefs(await getHealthPrefs());
      loadSummary();
    } catch (e) { Alert.alert("Não deu para sincronizar", (e as Error).message); }
    finally { setBusy(false); }
  };

  const connect = async () => {
    setBusy(true);
    try {
      if (await connectHealth()) { setPrefs(await getHealthPrefs()); await sync(); }
    } catch (e) { Alert.alert("Não deu para conectar", (e as Error).message); }
    finally { setBusy(false); }
  };

  const toggle = async (k: "writeWorkouts" | "writeWeight", v: boolean) => setPrefs(await setHealthPrefs({ [k]: v }));

  if (!prefs) return <Screen><Loading /></Screen>;
  const today = sum?.days[0];

  return (
    <Screen>
      <Card>
        <Row>
          <Icon name="heart" size={22} color="#FF2D55" />
          <H2 style={{ flex: 1 }}>App Saúde, Apple Watch e relógios</H2>
        </Row>
        <P muted style={{ fontSize: 14 }}>
          O Treino lê do app Saúde do iPhone: peso, passos, calorias ativas, frequência cardíaca em repouso, sono e treinos do relógio.
          Funciona com o Apple Watch e com relógios que sincronizam com o Saúde (Garmin Connect, Polar Flow, Zepp/Amazfit, Withings, Oura…).
          O Coach e o relatório da semana passam a usar esses dados.
        </P>
      </Card>

      {!available ? (
        <Card>
          <Empty icon="phone-portrait-outline" title="Disponível no app instalado"
            text="O Expo Go não tem acesso ao app Saúde. A conexão funciona no Treino instalado pelo TestFlight ou pela App Store." />
        </Card>
      ) : !prefs.connected ? (
        <Button title={busy ? "Conectando…" : "Conectar ao app Saúde"} icon="link-outline" onPress={connect} disabled={busy} />
      ) : (
        <>
          <Card style={{ paddingVertical: 4, gap: 0 }}>
            <ListRow icon="checkmark-circle" title="Conectado ao app Saúde"
              subtitle={prefs.lastSync ? `Última sincronização: ${new Date(prefs.lastSync).toLocaleString("pt-BR")}` : "Ainda não sincronizado"} />
            <ListRow icon="barbell-outline" title="Salvar treinos no Saúde" subtitle="Musculação finalizada aqui conta nos anéis do Apple Watch"
              right={<Switch value={prefs.writeWorkouts} onValueChange={(v) => toggle("writeWorkouts", v)} trackColor={{ true: C.primary }} />} />
            <ListRow icon="scale-outline" title="Salvar peso no Saúde" subtitle="O peso registrado na aba Evolução vai também para o Saúde"
              right={<Switch value={prefs.writeWeight} onValueChange={(v) => toggle("writeWeight", v)} trackColor={{ true: C.primary }} />} />
          </Card>
          <P muted style={{ fontSize: 12 }}>
            Se você inicia o treino no próprio relógio, desligue “Salvar treinos no Saúde” para não contar duas vezes.
          </P>
          <Button title={busy ? "Sincronizando…" : "Sincronizar agora"} icon="sync-outline" variant="secondary" onPress={sync} disabled={busy} />
        </>
      )}

      {today && (
        <Card>
          <H2>Hoje ({fmtDate(today.date)})</H2>
          <Row style={{ gap: 10 }}>
            <Stat icon="footsteps-outline" value={n(today.steps)} label="passos" />
            <Stat icon="flame-outline" value={n(today.active_kcal)} label="kcal ativas" />
            <Stat icon="heart-outline" value={n(today.resting_hr)} label="FC repouso" />
            <Stat icon="moon-outline" value={today.sleep_h == null ? "—" : String(today.sleep_h).replace(".", ",")} label="h de sono" />
          </Row>
        </Card>
      )}

      {sum && sum.workouts.length > 0 && (
        <Card>
          <H2>Treinos do relógio</H2>
          {sum.workouts.slice(0, 10).map((w) => (
            <Row key={w.uuid} style={{ justifyContent: "space-between" }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontWeight: "600" }}>{w.activity}</Text>
                <Text style={{ color: C.muted, fontSize: 12 }}>{fmtDate(w.date)}{w.source ? ` · ${w.source}` : ""}</Text>
              </View>
              <Text style={{ color: C.muted }}>{Math.round(w.duration_min)} min{w.kcal ? ` · ${w.kcal} kcal` : ""}</Text>
            </Row>
          ))}
        </Card>
      )}

      {available && prefs.connected && (
        <Button title="Desconectar" variant="ghost" small onPress={() => Alert.alert("Desconectar do Saúde?",
          "O Treino para de ler e gravar no Saúde. Para tirar a permissão por completo: Ajustes > Saúde > Acesso a Dados e Dispositivos > Treino.",
          [{ text: "Cancelar", style: "cancel" },
            { text: "Abrir Ajustes", onPress: () => Linking.openURL("app-settings:") },
            { text: "Desconectar", style: "destructive", onPress: async () => { await disconnectHealth(); setPrefs(await getHealthPrefs()); } }])} />
      )}
    </Screen>
  );
}

function Stat({ icon, value, label }: { icon: Parameters<typeof Icon>[0]["name"]; value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: "center", gap: 2 }}>
      <Icon name={icon} size={18} color={C.accent} />
      <Text style={{ color: C.text, fontWeight: "800", fontSize: 16 }}>{value}</Text>
      <Text style={{ color: C.muted, fontSize: 11, textAlign: "center" }}>{label}</Text>
    </View>
  );
}
