import { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, type Exercise } from "@/lib/api";
import { ExerciseThumb } from "@/components/ExerciseMedia";
import { C, Card, Chip, Divider, Empty, ErrorBox, Icon, Loading, Row, Screen } from "@/components/ui";

export default function ExercisesScreen() {
  const [all, setAll] = useState<Exercise[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setError(null); setAll(await api<Exercise[]>("/api/exercises")); } catch (e) { setError((e as Error).message); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const groups = useMemo(() => [...new Set((all ?? []).map((e) => e.muscle.split(" (")[0].split(" /")[0]))], [all]);
  const list = (all ?? []).filter((e) =>
    (!group || e.muscle.startsWith(group)) &&
    (!q || `${e.name} ${e.muscle} ${e.equipment}`.toLowerCase().includes(q.toLowerCase())));

  return (
    <Screen>
      <Row style={{ backgroundColor: C.card, borderRadius: 14, paddingHorizontal: 14 }}>
        <Icon name="search" size={18} color={C.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Buscar exercício, músculo ou aparelho" placeholderTextColor={C.muted}
          style={{ flex: 1, paddingVertical: 13, fontSize: 16, color: C.text }} />
      </Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }}
        contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
        <Chip label="Todos" active={!group} onPress={() => setGroup(null)} />
        {groups.map((g) => <Chip key={g} label={g} active={group === g} onPress={() => setGroup(group === g ? null : g)} />)}
      </ScrollView>

      {error ? <ErrorBox message={error} onRetry={load} /> : !all ? <Loading /> : list.length === 0 ? (
        <Empty icon="search-outline" title="Nada encontrado" text="Tente outro nome ou grupo muscular." />
      ) : (
        <Card style={{ paddingVertical: 6, gap: 0 }}>
          {list.map((e, i) => (
            <View key={e.id}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => router.push(`/exercise/${e.id}`)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                <Row style={{ gap: 14, paddingVertical: 10 }}>
                  <ExerciseThumb images={e.images} size={52} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ color: C.text, fontSize: 15, fontWeight: "600" }}>{e.name}</Text>
                    <Text style={{ color: C.muted, fontSize: 13 }}>{e.muscle} · {e.equipment}</Text>
                  </View>
                  <Icon name="chevron-forward" size={18} color={C.muted} />
                </Row>
              </Pressable>
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}
