import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { router } from "expo-router";
import { api } from "@/lib/api";
import { DEFAULT_ANSWERS, isSelected, QUESTIONS, toggleAnswer, type Answers, type Plan } from "@/lib/questions";
import { PlanPreview } from "@/components/PlanPreview";
import { Button, Chip, ErrorBox, H2, Loading, P, Row, Screen } from "@/components/ui";

// Refaz a divisão pelo questionário (regras no servidor, sem IA)
export default function BuildPlanScreen() {
  const [answers, setAnswers] = useState<Answers | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Começa com as respostas anteriores, se houver
  useEffect(() => {
    api<{ answers: Answers | null }>("/api/plan")
      .then((r) => setAnswers({ ...DEFAULT_ANSWERS, ...(r.answers ?? {}) }))
      .catch(() => setAnswers(DEFAULT_ANSWERS));
  }, []);

  if (!answers) return <Screen><Loading /></Screen>;

  const preview = async () => {
    try { setBusy(true); setError(null); setPlan(await api<Plan>("/api/plan/preview", { body: { answers } })); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const apply = () => Alert.alert("Substituir sua divisão?", "Os treinos da semana serão trocados por estes. Seu histórico de cargas continua salvo.", [
    { text: "Cancelar", style: "cancel" },
    { text: "Substituir", style: "destructive", onPress: async () => {
      try { setBusy(true); await api("/api/plan/apply", { body: { answers } }); router.dismissTo("/divisao"); }
      catch (e) { setError((e as Error).message); } finally { setBusy(false); }
    } },
  ]);

  if (plan) {
    return (
      <Screen>
        <PlanPreview plan={plan} />
        {error && <ErrorBox message={error} />}
        <Button title={busy ? "Salvando…" : "Usar este treino"} onPress={apply} disabled={busy} />
        <Button title="Mudar respostas" variant="ghost" onPress={() => setPlan(null)} />
      </Screen>
    );
  }

  return (
    <Screen>
      <P muted>Ajuste as respostas e veja a divisão sugerida antes de trocar.</P>
      {QUESTIONS.map((q) => (
        <View key={q.key} style={{ gap: 10, marginTop: 6 }}>
          <H2>{q.title}</H2>
          <Row style={{ flexWrap: "wrap" }}>
            {q.options.map((o) => (
              <Chip key={String(o.v)} label={o.label} active={isSelected(answers, q, o.v)}
                onPress={() => setAnswers(toggleAnswer(answers, q, o.v))} />
            ))}
          </Row>
        </View>
      ))}
      {error && <ErrorBox message={error} />}
      <Button title={busy ? "Montando…" : "Ver treino sugerido"} onPress={preview} disabled={busy} style={{ marginTop: 10 }} />
    </Screen>
  );
}
