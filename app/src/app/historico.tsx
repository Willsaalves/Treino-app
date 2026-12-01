import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { addDays, api, isoDate, prettyDate, type HistoryDay } from "@/lib/api";
import { Bar, Button, C, Card, Chip, Empty, ErrorBox, H2, Icon, Loading, P, Row, Screen } from "@/components/ui";

const PERIODS = [{ days: 30, label: "30 dias" }, { days: 90, label: "3 meses" }, { days: 365, label: "1 ano" }];
const kg = (n: number) => n.toLocaleString("pt-BR");

export default function HistoryScreen() {
  const [days, setDays] = useState(30);
  const [list, setList] = useState<HistoryDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try { setError(null); setList(await api<HistoryDay[]>(`/api/history?days=${days}`)); } catch (e) { setError((e as Error).message); }
  }, [days]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (error) return <Screen><ErrorBox message={error} onRetry={load} /></Screen>;

  // Resumo do período e da semana atual (segunda a domingo)
  const today = isoDate();
  const dow = new Date(today + "T12:00:00").getDay();
  const monday = addDays(today, dow === 0 ? -6 : 1 - dow);
  const thisWeek = list?.filter((d) => d.date >= monday).length ?? 0;
  const totalVolume = list?.reduce((a, d) => a + d.volume, 0) ?? 0;
  const prs = list?.reduce((a, d) => a + d.exercises.filter((e) => e.pr).length, 0) ?? 0;

  // Séries por grupo muscular nesta semana (referência para hipertrofia: 10–20 séries por grupo na semana)
  const volume = new Map<string, number>();
  for (const d of list?.filter((x) => x.date >= monday) ?? [])
    for (const e of d.exercises) volume.set(e.muscle, (volume.get(e.muscle) ?? 0) + e.sets.length);
  const muscles = [...volume.entries()].sort((a, b) => b[1] - a[1]);

  return (
    <Screen refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}>
      <Row>{PERIODS.map((p) => <Chip key={p.days} label={p.label} active={days === p.days} onPress={() => { setDays(p.days); setList(null); }} />)}</Row>

      {!list ? <Loading /> : (
        <>
          <Row style={{ gap: 10 }}>
            <Stat icon="calendar-outline" value={String(list.length)} label="treinos" />
            <Stat icon="flame-outline" value={`${thisWeek}`} label="nesta semana" />
            <Stat icon="trophy-outline" value={String(prs)} label="recordes" />
          </Row>
          {totalVolume > 0 && <P muted style={{ fontSize: 13, textAlign: "center" }}>Volume total no período: {kg(totalVolume)} kg</P>}

          <Card>
            <H2>Séries por grupo nesta semana</H2>
            <P muted style={{ fontSize: 13 }}>Para crescer, mire 10–20 séries por grupo na semana.</P>
            {muscles.length === 0 ? <P muted style={{ fontSize: 14 }}>Nenhuma série registrada desde segunda.</P> : muscles.map(([m, n]) => (
              <View key={m} style={{ gap: 4 }}>
                <Row style={{ justifyContent: "space-between" }}>
                  <Text style={{ color: C.text, fontWeight: "600" }}>{m}</Text>
                  <Text style={{ color: n >= 10 ? C.green : n >= 6 ? C.yellow : C.muted, fontWeight: "700" }}>
                    {n} {n >= 20 ? "· no limite" : n >= 10 ? "· ok" : `· faltam ${10 - n}`}
                  </Text>
                </Row>
                <Bar value={Math.min(n, 20)} goal={20} color={n >= 10 ? C.green : n >= 6 ? C.yellow : C.accent} />
              </View>
            ))}
          </Card>
          <Button title="Relatório da semana (IA)" icon="sparkles-outline" variant="secondary" onPress={() => router.push("/relatorio")} />

          {list.length === 0 && (
            <Card><Empty icon="barbell-outline" title="Nenhum treino no período" text="Registre as séries na aba Treino e elas aparecem aqui." /></Card>
          )}

          {list.map((d) => {
            const expanded = open === d.date;
            const dayPrs = d.exercises.filter((e) => e.pr).length;
            return (
              <Card key={d.date}>
                <Pressable onPress={() => setOpen(expanded ? null : d.date)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                  <Row style={{ gap: 12 }}>
                    <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: d.finished ? C.greenSoft : C.cardAlt, alignItems: "center", justifyContent: "center" }}>
                      <Icon name={d.finished ? "checkmark-done" : "barbell-outline"} size={20} color={d.finished ? C.green : C.muted} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ color: C.muted, fontSize: 12, fontWeight: "600" }}>{prettyDate(d.date)}</Text>
                      <Text style={{ color: C.text, fontSize: 16, fontWeight: "700" }} numberOfLines={1}>{d.name}</Text>
                      <Text style={{ color: C.muted, fontSize: 13 }}>
                        {d.exercises.length} exercícios · {d.sets} séries{d.volume ? ` · ${kg(d.volume)} kg` : ""}
                        {d.finished && d.total ? ` · ${d.done}/${d.total} feitos` : ""}
                      </Text>
                    </View>
                    {dayPrs > 0 && (
                      <Row style={{ gap: 3 }}><Icon name="trophy" size={15} color={C.yellow} /><Text style={{ color: C.yellow, fontWeight: "700" }}>{dayPrs}</Text></Row>
                    )}
                    <Icon name={expanded ? "chevron-up" : "chevron-down"} size={18} color={C.muted} />
                  </Row>
                </Pressable>

                {expanded && (
                  <View style={{ gap: 10, marginTop: 4 }}>
                    {d.exercises.length === 0 && <P muted style={{ fontSize: 14 }}>Treino finalizado sem séries registradas.</P>}
                    {d.exercises.map((e) => (
                      <Pressable key={e.exercise_id} onPress={() => router.push(`/exercise/${e.exercise_id}`)}
                        style={{ backgroundColor: C.cardAlt, borderRadius: 12, padding: 10, gap: 4 }}>
                        <Row style={{ justifyContent: "space-between" }}>
                          <Text style={{ color: C.text, fontWeight: "700", flex: 1 }}>{e.name}</Text>
                          {e.pr && <Text style={{ color: C.yellow, fontWeight: "700", fontSize: 12 }}>🏆 recorde</Text>}
                        </Row>
                        <Text style={{ color: C.muted, fontSize: 13 }}>{e.sets.map((s) => `${kg(s.weight)}kg×${s.reps}`).join("  ·  ")}</Text>
                      </Pressable>
                    ))}
                    <Pressable onPress={() => router.navigate({ pathname: "/", params: { date: d.date } })} hitSlop={8}>
                      <Text style={{ color: C.accent, fontWeight: "600", textAlign: "right" }}>Abrir este dia no Treino ›</Text>
                    </Pressable>
                  </View>
                )}
              </Card>
            );
          })}
        </>
      )}
    </Screen>
  );
}

function Stat({ icon, value, label }: { icon: Parameters<typeof Icon>[0]["name"]; value: string; label: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: C.card, borderRadius: 16, padding: 12, alignItems: "center", gap: 2 }}>
      <Icon name={icon} size={18} color={C.accent} />
      <H2 style={{ fontSize: 20 }}>{value}</H2>
      <Text style={{ color: C.muted, fontSize: 12 }}>{label}</Text>
    </View>
  );
}
