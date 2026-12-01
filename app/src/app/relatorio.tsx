import { useCallback, useState } from "react";
import { Alert, Text } from "react-native";
import { useFocusEffect } from "expo-router";
import { api, type WeeklyReport } from "@/lib/api";
import { withAi } from "@/lib/consent";
import { Markdown } from "@/components/Markdown";
import { Button, C, Card, Empty, ErrorBox, H2, Icon, Loading, P, Row, Screen } from "@/components/ui";

const fmt = (d: string) => d.split("-").reverse().slice(0, 2).join("/");
const weekLabel = (monday: string) => {
  const end = new Date(monday + "T12:00:00");
  end.setDate(end.getDate() + 6);
  return `${fmt(monday)} a ${String(end.getDate()).padStart(2, "0")}/${String(end.getMonth() + 1).padStart(2, "0")}`;
};

export default function ReportScreen() {
  const [list, setList] = useState<WeeklyReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);

  const load = useCallback(async () => {
    try { setError(null); setList(await api<WeeklyReport[]>("/api/reports/weekly")); } catch (e) { setError((e as Error).message); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const generate = async () => {
    setBusy(true);
    try {
      const r = await withAi(() => api<WeeklyReport>("/api/reports/weekly", { method: "POST", timeoutMs: 180000 }));
      if (r) setList((l) => [r, ...(l ?? []).filter((x) => x.week !== r.week)]);
    } catch (e) { Alert.alert("Não deu para gerar", (e as Error).message); }
    finally { setBusy(false); }
  };

  if (error) return <Screen><ErrorBox message={error} onRetry={load} /></Screen>;
  if (!list) return <Screen><Loading /></Screen>;
  const [latest, ...older] = list;

  return (
    <Screen>
      <P muted style={{ fontSize: 14 }}>
        A IA junta seus treinos (volume por grupo, recordes), peso, cintura, dieta, água e sono da semana e diz as 3 prioridades da próxima.
        Melhor no domingo à noite, com a semana completa.
      </P>
      <Button title={busy ? "Gerando… (até 1 min)" : latest ? "Atualizar relatório desta semana" : "Gerar relatório desta semana"}
        icon="sparkles-outline" onPress={generate} disabled={busy} />
      {busy && <Loading />}

      {!latest ? (
        <Card><Empty icon="document-text-outline" title="Nenhum relatório ainda" text="Gere o primeiro para ver como foi a semana." /></Card>
      ) : (
        <Card>
          <Row>
            <Icon name="calendar-outline" size={18} color={C.accent} />
            <H2 style={{ flex: 1 }}>Semana {weekLabel(latest.week)}</H2>
          </Row>
          <Markdown text={latest.content} />
        </Card>
      )}

      {older.length > 0 && <Text style={{ color: C.muted, fontWeight: "700", marginTop: 4 }}>Semanas anteriores</Text>}
      {older.map((r) => (
        <Card key={r.id}>
          <Button title={`Semana ${weekLabel(r.week)}`} variant="ghost" small icon={open === r.id ? "chevron-up" : "chevron-down"}
            onPress={() => setOpen(open === r.id ? null : r.id)} />
          {open === r.id && <Markdown text={r.content} />}
        </Card>
      ))}
    </Screen>
  );
}
