import { useCallback, useEffect, useState } from "react";
import { Alert, Switch, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, logout, useConfig, type Me, type Status } from "@/lib/api";
import { setAiConsent } from "@/lib/consent";
import { Button, C, Card, Chip, Divider, ErrorBox, H2, Input, Label, ListRow, Loading, P, Row, Screen } from "@/components/ui";

const GOAL_FIELDS: [key: string, label: string][] = [
  ["goal_kcal", "Calorias"], ["goal_protein_g", "Proteína (g)"], ["goal_water_ml", "Água (ml)"], ["goal_sleep_h", "Sono (h)"],
];

export default function ProfileScreen() {
  const serverUrl = useConfig().config.url;
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", sex: "m" as "m" | "f", age: "", height_cm: "" });
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const m = await api<Me>("/api/me");
      setMe(m);
      setForm({ name: m.user.name, sex: m.user.sex, age: String(m.user.age), height_cm: String(m.user.height_cm) });
      setSettings(m.settings);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (error) return <Screen><ErrorBox message={error} onRetry={load} /></Screen>;
  if (!me) return <Screen><Loading /></Screen>;

  const save = async () => {
    setSaving(true);
    try {
      await api("/api/me", { method: "PUT", body: { name: form.name, sex: form.sex, age: Number(form.age), height_cm: Number(form.height_cm.replace(",", ".")) } });
      await api("/api/settings", { method: "PUT", body: Object.fromEntries(
        [...GOAL_FIELDS.map(([k]) => k), "profile_notes"].map((k) => [k, settings[k] ?? ""])) });
      await load();
      Alert.alert("Pronto", "Perfil atualizado.");
    } catch (e) { Alert.alert("Erro", (e as Error).message); } finally { setSaving(false); }
  };

  const recalc = async () => {
    try { setSettings(await api<Record<string, string>>("/api/me/goals", { method: "POST" })); Alert.alert("Metas recalculadas", "Com base no seu peso mais recente e no seu objetivo."); }
    catch (e) { Alert.alert("Erro", (e as Error).message); }
  };

  const signOut = () => Alert.alert("Sair da conta?", "", [
    { text: "Cancelar", style: "cancel" },
    { text: "Sair", style: "destructive", onPress: () => logout() },
  ]);

  const initials = me.user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  return (
    <Screen>
      <Row style={{ gap: 14, marginBottom: 4 }}>
        <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: C.onPrimary, fontSize: 22, fontWeight: "700" }}>{initials}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <H2 style={{ fontSize: 20 }}>{me.user.name}</H2>
          <P muted style={{ fontSize: 14 }}>{me.user.email}</P>
          {settings.objective ? <P muted style={{ fontSize: 13 }}>{settings.objective}</P> : null}
        </View>
      </Row>

      <Card style={{ paddingVertical: 4, gap: 0 }}>
        <ListRow icon="calendar-outline" title="Minha divisão" onPress={() => router.push("/divisao")} />
        <Divider />
        <ListRow icon="sparkles-outline" title="Refazer questionário do treino" subtitle="Mudou o objetivo ou a rotina?" onPress={() => router.push("/montar-treino")} />
        <ListRow icon="time-outline" title="Histórico de treinos" onPress={() => router.push("/historico")} />
        <ListRow icon="stats-chart-outline" title="Relatório da semana (IA)" onPress={() => router.push("/relatorio")} />
        <ListRow icon="notifications-outline" title="Lembretes" subtitle="Pesagem, água, fotos e relatório" onPress={() => router.push("/lembretes")} />
        <ListRow icon="watch-outline" title="App Saúde e relógio" subtitle="Apple Watch, Garmin, Polar e outros via app Saúde" onPress={() => router.push("/saude")} />
      </Card>

      <Label style={{ marginTop: 8 }}>Seus dados</Label>
      <Card>
        <Input label="Nome" value={form.name} onChangeText={(name) => setForm({ ...form, name })} />
        <Label>Sexo</Label>
        <Row>
          <Chip label="Masculino" active={form.sex === "m"} onPress={() => setForm({ ...form, sex: "m" })} />
          <Chip label="Feminino" active={form.sex === "f"} onPress={() => setForm({ ...form, sex: "f" })} />
        </Row>
        <Row>
          <View style={{ flex: 1 }}><Input label="Idade" value={form.age} onChangeText={(age) => setForm({ ...form, age })} keyboardType="number-pad" /></View>
          <View style={{ flex: 1 }}><Input label="Altura (cm)" value={form.height_cm} onChangeText={(height_cm) => setForm({ ...form, height_cm })} keyboardType="number-pad" /></View>
        </Row>
        {me.weight_kg != null && <P muted style={{ fontSize: 13 }}>Peso atual: {me.weight_kg} kg (atualize em Evolução)</P>}
      </Card>

      <Label style={{ marginTop: 8 }}>Metas diárias</Label>
      <Card>
        <Row style={{ flexWrap: "wrap", gap: 12 }}>
          {GOAL_FIELDS.map(([k, label]) => (
            <View key={k} style={{ width: "47%" }}>
              <Input label={label} value={settings[k] ?? ""} onChangeText={(v) => setSettings({ ...settings, [k]: v })} keyboardType="decimal-pad" />
            </View>
          ))}
        </Row>
        <Button title="Recalcular pelo peso atual" icon="refresh" variant="secondary" small onPress={recalc} />
      </Card>

      <Label style={{ marginTop: 8 }}>Para o coach</Label>
      <Card>
        <Input value={settings.profile_notes ?? ""} onChangeText={(v) => setSettings({ ...settings, profile_notes: v })} multiline
          placeholder="Rotina, horários, restrições alimentares, o que o coach deve saber…" style={{ minHeight: 90, textAlignVertical: "top" }} />
      </Card>

      <Button title={saving ? "Salvando…" : "Salvar alterações"} onPress={save} disabled={saving} />
      <Label style={{ marginTop: 8 }}>Privacidade</Label>
      <Card style={{ paddingVertical: 4, gap: 0 }}>
        <ListRow icon="shield-checkmark-outline" title="Política de privacidade" onPress={() => router.push("/privacidade")} />
        <ListRow icon="key-outline" title="Trocar senha" onPress={() => router.push("/trocar-senha")} />
        <AiConsentRow initial={!!me.settings.ai_consent} />
        <ListRow icon="trash-outline" title="Excluir conta" subtitle="Apaga todos os seus dados" danger onPress={() => router.push("/excluir-conta")} />
      </Card>

      <Card style={{ paddingVertical: 4 }}>
        <ListRow icon="server-outline" title="Servidor" subtitle={serverUrl} onPress={() => router.push("/servidor")} />
        <StatusRows />
        <ListRow icon="log-out-outline" title="Sair da conta" danger onPress={signOut} />
      </Card>
    </Screen>
  );
}

/** Autorizar/retirar o envio de dados ao provedor de IA. */
function AiConsentRow({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const toggle = async (v: boolean) => {
    setBusy(true);
    try { setOn(await setAiConsent(v)); } catch (e) { Alert.alert("Erro", (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <ListRow icon="sparkles-outline" title="Usar inteligência artificial"
      subtitle={on ? "Autorizado: Coach, comida, fotos e relatório enviam dados ao provedor de IA" : "Desligado: nada é enviado à IA"}
      right={<Switch value={on} disabled={busy} onValueChange={toggle} trackColor={{ true: C.primary }} />} />
  );
}

const FEATURE: Record<string, string> = { coach: "Coach", comida: "Comida", fotos: "Fotos", relatorio: "Relatório" };

/** Último backup e custo da IA no mês (vem do servidor). */
function StatusRows() {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Status>("/api/status").then(setSt).catch(() => {}); }, []);
  if (!st) return null;
  const b = st.backup;
  const backupText = !b.configured ? "Desligado (defina BACKUP_DIR no server/.env)"
    : b.last ? `${b.last.ok ? "Último" : "Falhou"}: ${b.last.at.split("-").reverse().join("/")} · ${b.files} cópias guardadas` : "Ainda não feito";
  const usd = (n: number) => `US$ ${n.toFixed(n < 1 ? 3 : 2).replace(".", ",")}`;
  const aiText = st.ai.by_feature.length
    ? `${usd(st.ai.total)} em ${st.ai.month.split("-").reverse().join("/")} · ` + st.ai.by_feature.map((f) => `${FEATURE[f.feature] ?? f.feature} ${f.calls}×`).join(", ")
    : `Nada usado em ${st.ai.month.split("-").reverse().join("/")} ainda`;
  const backupNow = async () => {
    setBusy(true);
    try { const r = await api<Status["backup"]>("/api/backup", { method: "POST", timeoutMs: 120000 }); setSt({ ...st, backup: r }); }
    catch (e) { Alert.alert("Backup falhou", (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <ListRow icon={b.last && !b.last.ok ? "warning-outline" : "cloud-done-outline"} title={busy ? "Fazendo backup…" : "Backup automático"} subtitle={backupText}
        onPress={b.configured && !busy ? backupNow : undefined} />
      <ListRow icon="cash-outline" title="Custo da IA no mês" subtitle={aiText} />
    </>
  );
}
