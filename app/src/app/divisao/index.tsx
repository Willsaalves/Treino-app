import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, WEEKDAYS, type Day } from "@/lib/api";
import { C, Card, Divider, ErrorBox, Icon, Label, ListRow, Loading, P, Row, Screen } from "@/components/ui";

export default function SplitScreen() {
  const [days, setDays] = useState<Day[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setError(null); setDays(await api<Day[]>("/api/days")); } catch (e) { setError((e as Error).message); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (error) return <Screen><ErrorBox message={error} onRetry={load} /></Screen>;
  if (!days) return <Screen><Loading /></Screen>;

  return (
    <Screen>
      <Card style={{ paddingVertical: 4 }}>
        <ListRow icon="sparkles-outline" title="Montar treino pelo questionário" subtitle="Responda algumas perguntas e receba uma divisão nova"
          onPress={() => router.push("/montar-treino")} />
      </Card>

      <Label style={{ marginTop: 8 }}>Semana</Label>
      <Card style={{ paddingVertical: 4, gap: 0 }}>
        {[1, 2, 3, 4, 5, 6, 7].map((wd, i) => {
          const d = days.find((x) => x.weekday === wd);
          return (
            <View key={wd}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => router.push(`/divisao/${wd}`)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, paddingVertical: 14 })}>
                <Row style={{ alignItems: "flex-start" }}>
                  <Text style={{ color: d ? C.text : C.muted, fontWeight: "700", width: 64, fontSize: 15 }}>{WEEKDAYS[wd].slice(0, 3)}</Text>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ color: d ? C.text : C.muted, fontSize: 15, fontWeight: d ? "600" : "400" }}>{d ? d.name : "Descanso"}</Text>
                    {d && <P muted style={{ fontSize: 13, lineHeight: 18 }}>{d.items.map((it) => it.name).join(" · ")}</P>}
                  </View>
                  <Icon name="chevron-forward" size={18} color={C.muted} />
                </Row>
              </Pressable>
            </View>
          );
        })}
      </Card>
      <P muted style={{ fontSize: 13, textAlign: "center" }}>Toque num dia para trocar exercícios, séries e repetições.</P>
    </Screen>
  );
}
