import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { addDays, api, isoDate, prettyDate, type Diet } from "@/lib/api";
import { FoodList, FoodLogger } from "@/components/FoodLogger";
import { Bar, Button, C, Card, Chip, DateNav, Empty, ErrorBox, H2, Icon, Loading, P, Row, Screen } from "@/components/ui";

export default function DietScreen() {
  const [date, setDate] = useState(isoDate());
  const [d, setD] = useState<Diet | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setError(null); setD(await api<Diet>(`/api/diet?date=${date}`)); } catch (e) { setError((e as Error).message); }
  }, [date]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const patchDaily = async (patch: Record<string, unknown>) => {
    await api("/api/diet/daily", { method: "PUT", body: { date, ...patch } });
    load();
  };
  const toggleMeal = async (id: number, done: boolean) => {
    setD((prev) => prev && { ...prev, meals: prev.meals.map((m) => (m.id === id ? { ...m, done } : m)) });
    await api("/api/diet/check", { body: { date, meal_id: id, done } });
    load();
  };

  return (
    <Screen>
      <DateNav label={prettyDate(date)} onPrev={() => setDate(addDays(date, -1))} onNext={() => setDate(addDays(date, 1))} />

      {error ? <ErrorBox message={error} onRetry={load} /> : !d ? <Loading /> : (
        <>
          <Card style={{ gap: 16 }}>
            <Metric label="Proteína" value={d.totals.protein_g} goal={d.goals.protein_g} unit="g" />
            <Metric label="Calorias" value={d.totals.kcal} goal={d.goals.kcal} unit="kcal" />
            {(d.totals.carbs_g > 0 || d.totals.fat_g > 0) && (
              <P muted style={{ fontSize: 13, marginTop: -8 }}>Das comidas registradas: {d.totals.carbs_g} g de carboidratos · {d.totals.fat_g} g de gorduras</P>
            )}
            <Metric label="Água" value={d.daily.water_ml} goal={d.goals.water_ml} unit="ml" color={C.blue} />
            <Row style={{ flexWrap: "wrap" }}>
              <Button title="250 ml" icon="water-outline" variant="secondary" small onPress={() => patchDaily({ water_ml: d.daily.water_ml + 250 })} />
              <Button title="500 ml" icon="water-outline" variant="secondary" small onPress={() => patchDaily({ water_ml: d.daily.water_ml + 500 })} />
              <Button title="Creatina" icon={d.daily.creatine ? "checkmark" : "add"} variant={d.daily.creatine ? "success" : "secondary"} small
                onPress={() => patchDaily({ creatine: !d.daily.creatine })} />
              {d.daily.water_ml > 0 && <Button title="Zerar água" variant="ghost" small onPress={() => patchDaily({ water_ml: 0 })} />}
            </Row>
          </Card>

          <Row style={{ justifyContent: "space-between", marginTop: 6 }}>
            <H2>Refeições</H2>
            <Pressable onPress={() => router.push("/dieta-editar")} hitSlop={8}>
              <Text style={{ color: C.muted, fontWeight: "600" }}>Editar</Text>
            </Pressable>
          </Row>

          {d.meals.length === 0 ? (
            <Card>
              <Empty icon="restaurant-outline" title="Monte seu plano alimentar"
                text={`Sua meta é ~${d.goals.kcal} kcal e ${d.goals.protein_g} g de proteína por dia. Cadastre suas refeições para marcar o que comeu.`}
                action={<Button title="Adicionar refeições" small onPress={() => router.push("/dieta-editar")} />} />
            </Card>
          ) : d.meals.map((m) => (
            <Pressable key={m.id} onPress={() => toggleMeal(m.id, !m.done)}>
              <Card style={{ flexDirection: "row", gap: 14, alignItems: "flex-start" }}>
                <Icon name={m.done ? "checkmark-circle" : "ellipse-outline"} size={24} color={m.done ? C.green : C.border} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Row style={{ justifyContent: "space-between" }}>
                    <Text style={{ color: C.text, fontSize: 16, fontWeight: "700", flex: 1 }}>{m.name}</Text>
                    <Text style={{ color: C.muted, fontSize: 13 }}>{m.time}</Text>
                  </Row>
                  <Text style={{ color: C.muted, fontSize: 14, lineHeight: 20 }}>{m.items.join(" · ")}</Text>
                  {(m.protein_g > 0 || m.kcal > 0) && <Text style={{ color: C.muted, fontSize: 12 }}>{m.protein_g} g proteína · {m.kcal} kcal</Text>}
                </View>
              </Card>
            </Pressable>
          ))}

          <FoodLogger date={date} onAdded={load} />
          <FoodList foods={d.foods} onDelete={async (id) => { await api(`/api/diet/foods/${id}`, { method: "DELETE" }); load(); }} />
          {(d.daily.extra_protein_g > 0 || d.daily.extra_kcal > 0) && (
            <Row style={{ justifyContent: "space-between", paddingHorizontal: 4 }}>
              <P muted style={{ fontSize: 13 }}>Extras lançados antes: {d.daily.extra_protein_g} g · {d.daily.extra_kcal} kcal</P>
              <Button title="Zerar" variant="ghost" small onPress={() => patchDaily({ extra_protein_g: 0, extra_kcal: 0 })} />
            </Row>
          )}

          <Card>
            <Row><Icon name="moon-outline" size={18} /><H2>Sono da última noite</H2></Row>
            <Row style={{ flexWrap: "wrap" }}>
              {[5, 6, 6.5, 7, 7.5, 8, 9].map((h) => (
                <Chip key={h} label={`${String(h).replace(".", ",")} h`} active={d.daily.sleep_h === h} onPress={() => patchDaily({ sleep_h: h })} />
              ))}
            </Row>
          </Card>
        </>
      )}
    </Screen>
  );
}

function Metric({ label, value, goal, unit, color }: { label: string; value: number; goal: number; unit: string; color?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Text style={{ color: C.text, fontWeight: "600", fontSize: 15 }}>{label}</Text>
        <Text style={{ color: C.muted, fontSize: 14 }}>
          <Text style={{ color: C.text, fontWeight: "700" }}>{value}</Text> / {goal} {unit}
        </Text>
      </Row>
      <Bar value={value} goal={goal} color={color} />
    </View>
  );
}
