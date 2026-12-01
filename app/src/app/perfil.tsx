import { useCallback, useState } from "react";
import { Alert, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, logout, useConfig, type Me } from "@/lib/api";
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
      <Card style={{ paddingVertical: 4 }}>
        <ListRow icon="server-outline" title="Servidor" subtitle={serverUrl} onPress={() => router.push("/servidor")} />
        <ListRow icon="log-out-outline" title="Sair da conta" danger onPress={signOut} />
      </Card>
    </Screen>
  );
}
