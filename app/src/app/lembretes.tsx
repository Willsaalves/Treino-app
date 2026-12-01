import { useEffect, useState } from "react";
import { Alert, ScrollView, Switch, Text, View } from "react-native";
import { router } from "expo-router";
import { loadPhotoReminder, loadReminders, saveReminders, type PhotoReminder, type Reminders } from "@/lib/notify";
import { C, Card, Chip, Icon, ListRow, Loading, P, Row, Screen, type IconName } from "@/components/ui";

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"]; // índice + 1 = weekday (1 = domingo)
const hm = (h: number, m = 0) => `${h}:${String(m).padStart(2, "0")}`;

export default function RemindersScreen() {
  const [r, setR] = useState<Reminders | null>(null);
  const [photo, setPhoto] = useState<PhotoReminder | null>(null);
  useEffect(() => { loadReminders().then(setR); loadPhotoReminder().then(setPhoto); }, []);

  const update = async (next: Reminders) => {
    setR(next);
    if (!(await saveReminders(next))) {
      setR({ ...next, weigh: { ...next.weigh, enabled: false }, water: { ...next.water, enabled: false }, report: { ...next.report, enabled: false } });
      Alert.alert("Notificações bloqueadas", "Libere as notificações do Expo Go em Ajustes > Notificações no iPhone.");
    }
  };
  if (!r) return <Screen><Loading /></Screen>;
  const toggleIn = (list: number[], v: number) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v].sort((a, b) => a - b));

  return (
    <Screen>
      <P muted style={{ fontSize: 14 }}>Os avisos ficam agendados no celular: chegam mesmo sem abrir o app. Tocar no aviso abre a tela certa.</P>

      <Section icon="scale-outline" title="Pesagem" subtitle="Em jejum, logo ao acordar. 3× por semana dá uma média confiável."
        enabled={r.weigh.enabled} onToggle={(v) => update({ ...r, weigh: { ...r.weigh, enabled: v } })}>
        <Chips items={WEEKDAYS.map((w, i) => ({ label: w, active: r.weigh.weekdays.includes(i + 1),
          onPress: () => { const days = toggleIn(r.weigh.weekdays, i + 1); if (days.length) update({ ...r, weigh: { ...r.weigh, weekdays: days } }); } }))} />
        <Chips items={[[6, 30], [7, 0], [7, 15], [7, 30], [8, 0]].map(([h, m]) => ({ label: hm(h, m), active: r.weigh.hour === h && r.weigh.minute === m,
          onPress: () => update({ ...r, weigh: { ...r.weigh, hour: h, minute: m } }) }))} />
      </Section>

      <Section icon="water-outline" title="Água" subtitle="Lembretes ao longo do dia para bater a meta."
        enabled={r.water.enabled} onToggle={(v) => update({ ...r, water: { ...r.water, enabled: v } })}>
        <Chips items={[8, 10, 12, 13, 15, 16, 18, 19, 21].map((h) => ({ label: hm(h), active: r.water.hours.includes(h),
          onPress: () => { const hours = toggleIn(r.water.hours, h); if (hours.length) update({ ...r, water: { ...r.water, hours } }); } }))} />
      </Section>

      <Section icon="stats-chart-outline" title="Relatório da semana" subtitle="A IA resume sua semana e dá as 3 prioridades da próxima."
        enabled={r.report.enabled} onToggle={(v) => update({ ...r, report: { ...r.report, enabled: v } })}>
        <Chips items={WEEKDAYS.map((w, i) => ({ label: w, active: r.report.weekday === i + 1, onPress: () => update({ ...r, report: { ...r.report, weekday: i + 1 } }) }))} />
        <Chips items={[[18, 0], [19, 0], [20, 0], [21, 0]].map(([h, m]) => ({ label: hm(h, m), active: r.report.hour === h,
          onPress: () => update({ ...r, report: { ...r.report, hour: h, minute: m } }) }))} />
      </Section>

      <Card style={{ paddingVertical: 4 }}>
        <ListRow icon="camera-outline" title="Fotos da semana"
          subtitle={photo?.enabled ? `Ligado: ${WEEKDAYS[photo.weekday - 1]} às ${hm(photo.hour, photo.minute)}` : "Configure na aba Evolução"}
          onPress={() => router.push("/evolucao")} />
      </Card>
      <Text style={{ color: C.muted, fontSize: 12, textAlign: "center" }}>
        Sugestão: pesagem seg/qua/sex 7:15 · água 10h, 13h, 16h, 19h · relatório domingo 20h
      </Text>
    </Screen>
  );
}

function Section({ icon, title, subtitle, enabled, onToggle, children }: {
  icon: IconName; title: string; subtitle: string; enabled: boolean; onToggle: (v: boolean) => void; children: React.ReactNode;
}) {
  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <Row style={{ flex: 1 }}>
          <Icon name={icon} size={20} color={C.accent} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.text, fontWeight: "700", fontSize: 16 }}>{title}</Text>
            <Text style={{ color: C.muted, fontSize: 13 }}>{subtitle}</Text>
          </View>
        </Row>
        <Switch value={enabled} onValueChange={onToggle} trackColor={{ true: C.primary }} />
      </Row>
      {enabled && children}
    </Card>
  );
}

function Chips({ items }: { items: { label: string; active: boolean; onPress: () => void }[] }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
      {items.map((it) => <Chip key={it.label} label={it.label} active={it.active} onPress={it.onPress} />)}
    </ScrollView>
  );
}
