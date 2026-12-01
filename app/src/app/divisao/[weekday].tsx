import { useEffect, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { api, WEEKDAYS, type Day, type Exercise } from "@/lib/api";
import { ExerciseThumb } from "@/components/ExerciseMedia";
import { Button, C, Card, IconButton, Input, Loading, P, Row, Screen } from "@/components/ui";

type Item = { exercise_id: string; name: string; sets: string; rep_min: string; rep_max: string; images: string[] };

export default function EditDayScreen() {
  const weekday = Number(useLocalSearchParams<{ weekday: string }>().weekday);
  const [name, setName] = useState("");
  const [items, setItems] = useState<Item[] | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [picker, setPicker] = useState<{ index: number | null } | null>(null); // null index = adicionar
  const [q, setQ] = useState("");

  useEffect(() => {
    Promise.all([api<Day[]>("/api/days"), api<Exercise[]>("/api/exercises")]).then(([days, exs]) => {
      const d = days.find((x) => x.weekday === weekday);
      setName(d?.name ?? "");
      setItems(d?.items.map((i) => ({ exercise_id: i.exercise_id, name: i.name, sets: String(i.sets), rep_min: String(i.rep_min), rep_max: String(i.rep_max), images: i.images })) ?? []);
      setExercises(exs);
    }).catch((e) => Alert.alert("Erro", (e as Error).message));
  }, [weekday]);

  const update = (i: number, patch: Partial<Item>) => setItems((arr) => arr!.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const move = (i: number, dir: -1 | 1) => setItems((arr) => {
    const a = [...arr!]; const j = i + dir;
    if (j < 0 || j >= a.length) return a;
    [a[i], a[j]] = [a[j], a[i]]; return a;
  });

  const pick = (ex: Exercise) => {
    if (picker?.index == null) setItems((a) => [...a!, { exercise_id: ex.id, name: ex.name, sets: "3", rep_min: "8", rep_max: "12", images: ex.images }]);
    else update(picker.index, { exercise_id: ex.id, name: ex.name, images: ex.images });
    setPicker(null); setQ("");
  };

  const save = async () => {
    if (!items) return;
    try {
      if (items.length === 0) {
        await api(`/api/days/${weekday}`, { method: "DELETE" });
      } else {
        await api(`/api/days/${weekday}`, { method: "PUT", body: {
          name: name.trim() || "Treino",
          items: items.map((i) => ({ exercise_id: i.exercise_id, sets: Number(i.sets) || 3, rep_min: Number(i.rep_min) || 8, rep_max: Number(i.rep_max) || 12 })),
        } });
      }
      router.back();
    } catch (e) { Alert.alert("Erro", (e as Error).message); }
  };

  if (!items) return <Screen><Loading /></Screen>;
  const filtered = exercises.filter((e) => !q || `${e.name} ${e.muscle}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <Screen>
      <Stack.Screen options={{ title: WEEKDAYS[weekday] }} />
      <Input label="Nome do treino" value={name} onChangeText={setName} placeholder="Ex.: Costas + bíceps" />
      {items.length === 0 && <P muted>Sem exercícios = dia de descanso.</P>}

      {items.map((it, i) => (
        <Card key={`${it.exercise_id}-${i}`}>
          <Row style={{ gap: 12 }}>
            <Pressable onPress={() => setPicker({ index: i })} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 12 }}>
              <ExerciseThumb images={it.images} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontSize: 15, fontWeight: "700" }}>{it.name}</Text>
                <Text style={{ color: C.muted, fontSize: 13 }}>Toque para trocar</Text>
              </View>
            </Pressable>
            <IconButton name="chevron-up" size={20} color={C.muted} onPress={() => move(i, -1)} />
            <IconButton name="chevron-down" size={20} color={C.muted} onPress={() => move(i, 1)} />
            <IconButton name="trash-outline" size={20} color={C.danger} onPress={() => setItems((a) => a!.filter((_, j) => j !== i))} />
          </Row>
          <Row>
            <View style={{ flex: 1 }}><Input label="Séries" value={it.sets} onChangeText={(v) => update(i, { sets: v })} keyboardType="number-pad" /></View>
            <View style={{ flex: 1 }}><Input label="Reps mín" value={it.rep_min} onChangeText={(v) => update(i, { rep_min: v })} keyboardType="number-pad" /></View>
            <View style={{ flex: 1 }}><Input label="Reps máx" value={it.rep_max} onChangeText={(v) => update(i, { rep_max: v })} keyboardType="number-pad" /></View>
          </Row>
        </Card>
      ))}

      <Button title="Adicionar exercício" icon="add" variant="secondary" onPress={() => setPicker({ index: null })} />
      <Button title="Salvar" onPress={save} />

      <Modal visible={!!picker} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setPicker(null)}>
        <View style={{ flex: 1, backgroundColor: C.bg, padding: 16, gap: 10 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Text style={{ color: C.text, fontSize: 20, fontWeight: "800" }}>Escolher exercício</Text>
            <IconButton name="close" onPress={() => setPicker(null)} />
          </Row>
          <Input value={q} onChangeText={setQ} placeholder="Buscar…" autoFocus />
          <ScrollView contentContainerStyle={{ gap: 2 }} keyboardShouldPersistTaps="handled">
            {filtered.map((e) => (
              <Pressable key={e.id} onPress={() => pick(e)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                <Row style={{ gap: 12, paddingVertical: 8 }}>
                  <ExerciseThumb images={e.images} size={44} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.text, fontSize: 15, fontWeight: "500" }}>{e.name}</Text>
                    <Text style={{ color: C.muted, fontSize: 12 }}>{e.muscle} · {e.equipment}</Text>
                  </View>
                </Row>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </Screen>
  );
}
