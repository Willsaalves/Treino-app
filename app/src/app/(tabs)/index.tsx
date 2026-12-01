import { useCallback, useEffect, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { addDays, api, isoDate, prettyDate, type LoggedSet, type Session, type Workout, type WorkoutItem } from "@/lib/api";
import { ExerciseThumb } from "@/components/ExerciseMedia";
import { cancelRestEnd, restEndHaptics, scheduleRestEnd } from "@/lib/notify";
import { Bar, Button, C, Card, DateNav, Empty, ErrorBox, H1, H2, Icon, IconButton, Label, Loading, Option, P, Row, Screen } from "@/components/ui";

export default function TodayScreen() {
  const [date, setDate] = useState(isoDate());
  // Vindo do Histórico: abre o dia escolhido
  const params = useLocalSearchParams<{ date?: string }>();
  useEffect(() => { if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) setDate(params.date); }, [params.date]);
  const [data, setData] = useState<Workout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [restEnds, setRestEnds] = useState<number | null>(null);
  const [finishing, setFinishing] = useState(false);

  const load = useCallback(async () => {
    try { setError(null); setData(await api<Workout>(`/api/workout?date=${date}`)); }
    catch (e) { setError((e as Error).message); }
  }, [date]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Descanso: aviso com som no fim (notificação local, funciona com o app em segundo plano)
  const startRest = (sec: number) => { setRestEnds(Date.now() + sec * 1000); scheduleRestEnd(sec); };
  const adjustRest = (delta: number) => setRestEnds((e) => {
    if (!e) return e;
    const next = Math.max(Date.now() + 5000, e + delta * 1000);
    scheduleRestEnd((next - Date.now()) / 1000);
    return next;
  });
  const stopRest = useCallback(() => { setRestEnds(null); cancelRestEnd(); }, []);

  const done = data?.items.reduce((a, it) => a + Math.min(it.logged.length, it.sets), 0) ?? 0;
  const total = data?.items.reduce((a, it) => a + it.sets, 0) ?? 0;

  return (
    <Screen refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}>
      <DateNav label={prettyDate(date)} onPrev={() => setDate(addDays(date, -1))} onNext={() => setDate(addDays(date, 1))} />

      {restEnds ? <RestTimer endsAt={restEnds} onDone={stopRest} onAdjust={adjustRest} /> : null}

      {error ? <ErrorBox message={error} onRetry={load} /> : !data ? <Loading /> : data.rest ? (
        <Card>
          <Empty icon="bed-outline" title="Dia de descanso"
            text="A recuperação também faz parte do treino. Capriche na proteína, na água e no sono."
            action={<Row>
              <Button title="Ver minha divisão" variant="secondary" small onPress={() => router.push("/divisao")} />
              <Button title="Histórico" variant="secondary" small icon="time-outline" onPress={() => router.push("/historico")} />
            </Row>} />
        </Card>
      ) : (
        <>
          <View style={{ gap: 8, marginBottom: 4 }}>
            <H1>{data.name}</H1>
            <Row style={{ justifyContent: "space-between" }}>
              <P muted style={{ fontSize: 14 }}>{data.items.length} exercícios</P>
              <P muted style={{ fontSize: 14 }}>{done} de {total} séries</P>
            </Row>
            <Bar value={done} goal={total} />
          </View>
          {data.session && <FinishedBanner session={data.session} date={date} onReopen={load} onEdit={() => setFinishing(true)} />}
          {data.items.map((it) => (
            <ExerciseCard key={`${date}-${it.id}`} item={it} date={date}
              markedDone={!!data.session?.done.includes(it.exercise_id)}
              onLogged={(rest) => { startRest(rest); load(); }} />
          ))}
          {!data.session && <Button title="Finalizar treino" icon="flag-outline" onPress={() => setFinishing(true)} />}
          <Row>
            <Button title="Histórico" variant="ghost" icon="time-outline" onPress={() => router.push("/historico")} style={{ flex: 1 }} />
            <Button title="Editar divisão" variant="ghost" icon="create-outline" onPress={() => router.push("/divisao")} style={{ flex: 1 }} />
          </Row>
          <FinishSheet visible={finishing} workout={data} onClose={() => setFinishing(false)}
            onFinished={(n, t) => {
              setFinishing(false); load();
              Alert.alert("Treino finalizado", n === t ? "Você fez todos os exercícios. Mandou bem!" : `Você fez ${n} de ${t} exercícios.`);
            }} />
        </>
      )}
    </Screen>
  );
}

function ExerciseCard({ item, date, markedDone, onLogged }: { item: WorkoutItem; date: string; markedDone: boolean; onLogged: (restSec: number) => void }) {
  const s = item.suggestion;
  const rest = item.rep_max <= 10 ? 120 : 75;
  const complete = item.logged.length >= item.sets || markedDone;
  return (
    <Card style={complete ? { opacity: 0.75 } : undefined}>
      <Pressable onPress={() => router.push(`/exercise/${item.exercise_id}`)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
        <Row style={{ gap: 14 }}>
          <ExerciseThumb images={item.images} size={60} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: "700" }}>{item.name}</Text>
            <Text style={{ color: C.muted, fontSize: 13 }}>{item.sets} × {item.rep_min}–{item.rep_max} · {item.muscle}</Text>
          </View>
          {complete ? <Icon name="checkmark-circle" size={22} color={C.green} /> : <Icon name="chevron-forward" size={18} color={C.muted} />}
        </Row>
      </Pressable>

      <Row style={{ alignItems: "flex-start", backgroundColor: C.cardAlt, borderRadius: 12, padding: 10 }}>
        <Icon name="sparkles-outline" size={15} color={C.accent} />
        <Text style={{ color: C.text, fontSize: 13, lineHeight: 18, flex: 1 }}>
          <Text style={{ fontWeight: "700" }}>{s.weight != null ? `${s.weight} kg × ${s.reps}` : "Escolha a carga"}</Text>
          <Text style={{ color: C.muted }}>  {s.reason}</Text>
        </Text>
      </Row>
      {item.notes ? <Text style={{ color: C.muted, fontSize: 12 }}>{item.notes}</Text> : null}

      <Row style={{ paddingHorizontal: 4 }}>
        <Label style={{ width: 28 }}>Série</Label>
        <Label style={{ width: 84, textAlign: "center" }}>kg</Label>
        <View style={{ width: 12 }} />
        <Label style={{ width: 64, textAlign: "center" }}>Reps</Label>
      </Row>
      {Array.from({ length: Math.max(item.sets, item.logged.length) }, (_, i) => (
        <SetRow key={i} n={i + 1} item={item} date={date}
          logged={item.logged.find((l) => l.set_number === i + 1)} onLogged={() => onLogged(rest)} />
      ))}
    </Card>
  );
}

function SetRow({ n, item, date, logged, onLogged }: { n: number; item: WorkoutItem; date: string; logged?: LoggedSet; onLogged: () => void }) {
  const prevSet = item.suggestion.last?.sets[n - 1];
  const [weight, setWeight] = useState(String(logged?.weight ?? item.suggestion.weight ?? prevSet?.weight ?? ""));
  const [reps, setReps] = useState(String(logged?.reps ?? ""));
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const w = Number(weight.replace(",", ".")), r = Number(reps || item.suggestion.reps);
    if (!(w >= 0) || !(r > 0) || weight === "") return;
    setBusy(true);
    try {
      await api("/api/logs", { body: { date, exercise_id: item.exercise_id, set_number: n, weight: w, reps: r } });
      if (!reps) setReps(String(r));
      onLogged();
    } finally { setBusy(false); }
  };

  const field = { backgroundColor: logged ? C.greenSoft : C.cardAlt, color: C.text, borderRadius: 10, paddingVertical: 10, fontSize: 16, textAlign: "center" as const, fontWeight: "600" as const };
  return (
    <Row style={{ paddingHorizontal: 4 }}>
      <Text style={{ width: 28, color: logged ? C.green : C.muted, fontWeight: "700", fontSize: 15 }}>{n}</Text>
      <TextInput value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="—" placeholderTextColor={C.muted}
        style={[field, { width: 84 }]} />
      <Text style={{ color: C.muted, width: 12, textAlign: "center" }}>×</Text>
      <TextInput value={reps} onChangeText={setReps} keyboardType="number-pad" placeholderTextColor={C.muted}
        placeholder={prevSet ? `${prevSet.reps}` : `${item.suggestion.reps}`} style={[field, { width: 64 }]} />
      <View style={{ flex: 1 }} />
      <Pressable onPress={save} disabled={busy} hitSlop={8}
        style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center",
          backgroundColor: logged ? C.green : C.cardAlt, opacity: busy || pressed ? 0.6 : 1 })}>
        <Icon name="checkmark" size={20} color={logged ? "#fff" : C.muted} />
      </Pressable>
    </Row>
  );
}

function RestTimer({ endsAt, onDone, onAdjust }: { endsAt: number; onDone: () => void; onAdjust: (deltaSec: number) => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  useEffect(() => {
    if (left !== 0) return;
    // Acabou agora com o app aberto: vibra (o som vem da notificação). Se voltou ao app depois, só fecha.
    if (Date.now() - endsAt < 2000) restEndHaptics();
    const t = setTimeout(onDone, 4000);
    return () => clearTimeout(t);
  }, [left === 0]);
  const small = { color: "#fff", fontWeight: "700" as const, fontSize: 13 };
  const pill = { backgroundColor: "#ffffff26", borderRadius: 10, paddingHorizontal: 9, paddingVertical: 5 };
  return (
    <Row style={{ backgroundColor: left ? C.primary : C.green, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 16, justifyContent: "space-between" }}>
      <Row>
        <Icon name={left ? "timer-outline" : "notifications"} size={20} color="#fff" />
        <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
          {left ? `Descanso ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Hora da próxima série!"}
        </Text>
      </Row>
      <Row style={{ gap: 6 }}>
        {left > 0 && <Pressable onPress={() => onAdjust(-15)} hitSlop={6} style={pill}><Text style={small}>−15s</Text></Pressable>}
        {left > 0 && <Pressable onPress={() => onAdjust(15)} hitSlop={6} style={pill}><Text style={small}>+15s</Text></Pressable>}
        <Pressable onPress={onDone} hitSlop={10}><Text style={{ color: "#ffffffB0", fontWeight: "600", marginLeft: 4 }}>{left ? "Pular" : "OK"}</Text></Pressable>
      </Row>
    </Row>
  );
}

function FinishedBanner({ session, date, onReopen, onEdit }: { session: Session; date: string; onReopen: () => void; onEdit: () => void }) {
  const reopen = () => Alert.alert("Reabrir treino?", "O treino volta a ficar em andamento. As séries registradas continuam salvas.", [
    { text: "Cancelar", style: "cancel" },
    { text: "Reabrir", onPress: async () => { await api(`/api/workout/finish?date=${date}`, { method: "DELETE" }); onReopen(); } },
  ]);
  return (
    <Row style={{ backgroundColor: C.greenSoft, borderRadius: 16, padding: 14, gap: 12 }}>
      <Icon name="trophy" size={22} color={C.green} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontWeight: "700", fontSize: 15 }}>Treino concluído</Text>
        <Text style={{ color: C.muted, fontSize: 13 }}>{session.done.length} de {session.total} exercícios feitos</Text>
      </View>
      <IconButton name="create-outline" color={C.muted} size={20} onPress={onEdit} />
      <IconButton name="refresh" color={C.muted} size={20} onPress={reopen} />
    </Row>
  );
}

/** Lista para marcar o que foi feito e finalizar o treino do dia. */
function FinishSheet({ visible, workout, onClose, onFinished }: {
  visible: boolean; workout: Workout; onClose: () => void; onFinished: (done: number, total: number) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  // Ao abrir: marca o que já tem série registrada (ou o que foi marcado antes)
  useEffect(() => {
    if (!visible) return;
    setSelected(new Set(workout.session?.done ?? workout.items.filter((i) => i.logged.length > 0).map((i) => i.exercise_id)));
  }, [visible, workout]);

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = selected.size === workout.items.length;

  const finish = async () => {
    setBusy(true);
    try {
      await api("/api/workout/finish", { body: { date: workout.date, exercise_ids: [...selected] } });
      onFinished(selected.size, workout.items.length);
    } catch (e) { Alert.alert("Erro", (e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <Row style={{ justifyContent: "space-between", padding: 20, paddingBottom: 8 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <H2 style={{ fontSize: 20 }}>Finalizar treino</H2>
            <P muted style={{ fontSize: 14 }}>Marque os exercícios que você fez hoje.</P>
          </View>
          <IconButton name="close" onPress={onClose} />
        </Row>
        <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8, gap: 10 }}>
          <Pressable onPress={() => setSelected(all ? new Set() : new Set(workout.items.map((i) => i.exercise_id)))} hitSlop={8}>
            <Text style={{ color: C.muted, fontWeight: "600", textAlign: "right" }}>{all ? "Desmarcar todos" : "Marcar todos"}</Text>
          </Pressable>
          {workout.items.map((it) => (
            <Option key={it.exercise_id} multi title={it.name} selected={selected.has(it.exercise_id)} onPress={() => toggle(it.exercise_id)}
              subtitle={it.logged.length ? `${it.logged.length} de ${it.sets} séries registradas` : `${it.sets} × ${it.rep_min}–${it.rep_max}`} />
          ))}
        </ScrollView>
        <View style={{ padding: 20, paddingBottom: 32 }}>
          <Button title={busy ? "Salvando…" : `Finalizar (${selected.size} de ${workout.items.length})`} onPress={finish} disabled={busy || selected.size === 0} />
        </View>
      </View>
    </Modal>
  );
}
