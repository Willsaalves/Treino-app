import { useCallback, useEffect, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { addDays, api, DEMO, isoDate, prettyDate, type LoggedSet, type Session, type Workout, type WorkoutItem } from "@/lib/api";
import { cachedGet, prefetch, send, useOfflineSync, type Pending } from "@/lib/offline";
import { saveWorkoutToHealth } from "@/lib/health";
import { ExerciseThumb } from "@/components/ExerciseMedia";
import { cancelRestEnd, restEndHaptics, scheduleRestEnd } from "@/lib/notify";
import { Bar, Button, C, Card, DateNav, Empty, ErrorBox, H1, H2, Icon, IconButton, Label, Loading, Option, P, Row, Screen } from "@/components/ui";

export default function TodayScreen() {
  // Vindo do Histórico: abre o dia escolhido (ajusta o estado quando o parâmetro muda, sem efeito)
  const params = useLocalSearchParams<{ date?: string }>();
  const validParam = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : null;
  const [date, setDate] = useState(validParam ?? isoDate());
  const [lastParam, setLastParam] = useState(validParam);
  if (validParam !== lastParam) { setLastParam(validParam); if (validParam) setDate(validParam); }
  const [data, setData] = useState<Workout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [restEnds, setRestEnds] = useState<number | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [offline, setOffline] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const r = await cachedGet<Workout>(`/api/workout?date=${date}`);
      setData(r.data); setOffline(r.offline);
      // Com internet: guarda os treinos dos próximos dias para abrir na academia mesmo sem sinal
      if (!r.offline && date === isoDate() && !prefetched) {
        prefetched = true;
        prefetch(Array.from({ length: 6 }, (_, i) => `/api/workout?date=${addDays(date, i + 1)}`));
      }
    }
    catch (e) { setError((e as Error).message); }
  }, [date]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  // Séries guardadas sem internet: envia quando a conexão volta e recarrega
  const pending = useOfflineSync(load);
  const shown = data ? withPending(data, pending) : null;
  const pendingCount = pending.filter((p) => p.path === "/api/logs").length;

  // Descanso: aviso com som no fim (notificação local, funciona com o app em segundo plano)
  const startRest = (sec: number) => { setRestEnds(nowMs() + sec * 1000); scheduleRestEnd(sec); };
  const adjustRest = (delta: number) => setRestEnds((e) => {
    if (!e) return e;
    const next = Math.max(nowMs() + 5000, e + delta * 1000);
    scheduleRestEnd((next - nowMs()) / 1000);
    return next;
  });
  const stopRest = useCallback(() => { setRestEnds(null); cancelRestEnd(); }, []);

  const done = shown?.items.reduce((a, it) => a + Math.min(it.logged.length, it.sets), 0) ?? 0;
  const total = shown?.items.reduce((a, it) => a + it.sets, 0) ?? 0;

  return (
    <Screen refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}>
      <DateNav label={prettyDate(date)} onPrev={() => setDate(addDays(date, -1))} onNext={() => setDate(addDays(date, 1))} />

      {restEnds ? <RestTimer endsAt={restEnds} onDone={stopRest} onAdjust={adjustRest} /> : null}

      {DEMO ? (
        <View style={{ backgroundColor: C.accentSoft, borderRadius: 10, padding: 10 }}>
          <Text style={{ color: C.text, fontSize: 13 }}>🧪 Modo demonstração: dados de exemplo, nada é salvo. Pode registrar séries à vontade.</Text>
        </View>
      ) : null}

      {(offline || pendingCount > 0) && (
        <Row style={{ backgroundColor: C.yellowSoft ?? C.cardAlt, borderRadius: 14, padding: 12 }}>
          <Icon name="cloud-offline-outline" size={18} color={C.text} />
          <Text style={{ color: C.text, fontSize: 13, flex: 1 }}>
            {offline ? "Sem conexão: mostrando o treino salvo no celular." : "Conexão de volta."}
            {pendingCount > 0 ? ` ${pendingCount} série(s) guardada(s), enviando ${offline ? "quando o sinal voltar" : "agora"}.` : ""}
          </Text>
        </Row>
      )}

      {error ? <ErrorBox message={error} onRetry={load} /> : !shown ? <Loading /> : shown.rest ? (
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
            <H1>{shown.name}</H1>
            <Row style={{ justifyContent: "space-between" }}>
              <P muted style={{ fontSize: 14 }}>{shown.items.length} exercícios</P>
              <P muted style={{ fontSize: 14 }}>{done} de {total} séries</P>
            </Row>
            <Bar value={done} goal={total} />
          </View>
          {shown.session && <FinishedBanner session={shown.session} date={date} onReopen={load} onEdit={() => setFinishing(true)} />}
          {shown.items.map((it) => (
            <ExerciseCard key={`${date}-${it.id}`} item={it} date={date}
              markedDone={!!shown.session?.done.includes(it.exercise_id)}
              onLogged={(rest) => { startRest(rest); load(); }} onChanged={load} />
          ))}
          {!shown.session && <Button title="Finalizar treino" icon="flag-outline" onPress={() => setFinishing(true)} />}
          <Row>
            <Button title="Histórico" variant="ghost" icon="time-outline" onPress={() => router.push("/historico")} style={{ flex: 1 }} />
            <Button title="Editar divisão" variant="ghost" icon="create-outline" onPress={() => router.push("/divisao")} style={{ flex: 1 }} />
          </Row>
          {finishing && <FinishSheet workout={shown} onClose={() => setFinishing(false)}
            onFinished={(n, t) => {
              setFinishing(false); load();
              Alert.alert("Treino finalizado", n === t ? "Você fez todos os exercícios. Mandou bem!" : `Você fez ${n} de ${t} exercícios.`);
            }} />}
        </>
      )}
    </Screen>
  );
}

let prefetched = false;
const nowMs = () => Date.now();

/** Junta ao treino as séries que estão na fila (registradas sem internet), marcadas como pendentes. */
function withPending(w: Workout, pending: Pending[]): Workout {
  const mine = pending.filter((p) => p.path === "/api/logs" && p.body.date === w.date);
  if (!mine.length) return w;
  return {
    ...w,
    items: w.items.map((it) => {
      const extra = mine.filter((p) => p.body.exercise_id === it.exercise_id).map((p): LoggedSet => ({
        id: -1, set_number: Number(p.body.set_number), weight: Number(p.body.weight), reps: Number(p.body.reps),
        rir: p.body.rir == null ? null : Number(p.body.rir), pending: true,
      }));
      if (!extra.length) return it;
      const nums = new Set(extra.map((x) => x.set_number));
      return { ...it, logged: [...it.logged.filter((l) => !nums.has(l.set_number)), ...extra].sort((a, b) => a.set_number - b.set_number) };
    }),
  };
}

const autoRest = (item: WorkoutItem) => item.rest_sec ?? (item.rep_max <= 6 ? 180 : item.rep_max <= 10 ? 120 : 75);
const fmtRest = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const REST_OPTIONS = [60, 90, 120, 150, 180, 240];

function ExerciseCard({ item, date, markedDone, onLogged, onChanged }: {
  item: WorkoutItem; date: string; markedDone: boolean; onLogged: (restSec: number) => void; onChanged: () => void;
}) {
  const s = item.suggestion;
  const rest = autoRest(item);
  const chooseRest = () => Alert.alert(`Descanso: ${item.name}`, "Tempo entre as séries deste exercício.", [
    ...REST_OPTIONS.map((sec) => ({
      text: `${fmtRest(sec)}${sec === item.rest_sec ? "  ✓" : ""}`,
      onPress: () => api(`/api/workout-items/${item.id}/rest`, { method: "PUT", body: { rest_sec: sec } }).then(onChanged).catch((e) => Alert.alert("Erro", e.message)),
    })),
    { text: `Automático${item.rest_sec == null ? "  ✓" : ""}`, onPress: () => api(`/api/workout-items/${item.id}/rest`, { method: "PUT", body: { rest_sec: null } }).then(onChanged).catch((e) => Alert.alert("Erro", e.message)) },
    { text: "Cancelar", style: "cancel" },
  ]);
  const complete = item.logged.length >= item.sets || markedDone;
  return (
    <Card style={complete ? { opacity: 0.75 } : undefined}>
      <Pressable onPress={() => router.push(`/exercise/${item.exercise_id}`)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
        <Row style={{ gap: 14 }}>
          <ExerciseThumb images={item.images} size={60} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: "700" }}>{item.name}</Text>
            <Text style={{ color: C.muted, fontSize: 13 }}>{item.sets} × {item.rep_min}–{item.rep_max} · {item.muscle}</Text>
            <Pressable onPress={chooseRest} hitSlop={8} style={{ alignSelf: "flex-start", marginTop: 2 }}>
              <Row style={{ gap: 4 }}>
                <Icon name="timer-outline" size={13} color={C.accent} />
                <Text style={{ color: C.accent, fontSize: 12, fontWeight: "600" }}>
                  Descanso {fmtRest(rest)}{item.rest_sec == null ? " (auto)" : ""}
                </Text>
              </Row>
            </Pressable>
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
        <Label style={{ width: 74, textAlign: "center" }}>kg</Label>
        <View style={{ width: 10 }} />
        <Label style={{ width: 54, textAlign: "center" }}>Reps</Label>
        <Pressable hitSlop={8} onPress={() => Alert.alert("RIR (opcional)", "Quantas repetições ainda sobravam no fim da série.\n\n0 = não dava mais nenhuma (falha)\n1–2 = perto do limite (ideal)\n3+ = ficou leve\n\nCom isso a sugestão de carga fica mais certa.")}>
          <Label style={{ width: 46, textAlign: "center" }}>RIR ⓘ</Label>
        </Pressable>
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
  const [rir, setRir] = useState(logged?.rir != null ? String(logged.rir) : "");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const w = Number(weight.replace(",", ".")), r = Number(reps || item.suggestion.reps);
    if (!(w >= 0) || !(r > 0) || weight === "") return;
    setBusy(true);
    try {
      const body = { date, exercise_id: item.exercise_id, set_number: n, weight: w, reps: r, rir: rir === "" ? null : Number(rir) };
      // Sem internet a série fica guardada no celular e é enviada depois (mesma série = substitui, não duplica)
      await send("/api/logs", body, { key: `log ${date} ${item.exercise_id} ${n}` });
      if (!reps) setReps(String(r));
      onLogged();
    } catch (e) { Alert.alert("Não salvou", (e as Error).message); }
    finally { setBusy(false); }
  };

  const bg = logged?.pending ? C.yellowSoft : logged ? C.greenSoft : C.cardAlt;
  const field = { backgroundColor: bg, color: C.text, borderRadius: 10, paddingVertical: 10, fontSize: 16, textAlign: "center" as const, fontWeight: "600" as const };
  return (
    <Row style={{ paddingHorizontal: 4 }}>
      <Text style={{ width: 28, color: logged ? (logged.pending ? C.yellow : C.green) : C.muted, fontWeight: "700", fontSize: 15 }}>{n}</Text>
      <TextInput value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="—" placeholderTextColor={C.muted}
        style={[field, { width: 74 }]} />
      <Text style={{ color: C.muted, width: 10, textAlign: "center" }}>×</Text>
      <TextInput value={reps} onChangeText={setReps} keyboardType="number-pad" placeholderTextColor={C.muted}
        placeholder={prevSet ? `${prevSet.reps}` : `${item.suggestion.reps}`} style={[field, { width: 54 }]} />
      <TextInput value={rir} onChangeText={(t) => setRir(t.replace(/[^0-9]/g, "").slice(0, 1))} keyboardType="number-pad" placeholder="–"
        placeholderTextColor={C.muted} style={[field, { width: 46, fontSize: 15 }]} />
      <View style={{ flex: 1 }} />
      <Pressable onPress={save} disabled={busy} hitSlop={8}
        style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center",
          backgroundColor: logged ? (logged.pending ? C.yellow : C.green) : C.cardAlt, opacity: busy || pressed ? 0.6 : 1 })}>
        <Icon name={logged?.pending ? "cloud-upload-outline" : "checkmark"} size={20} color={logged ? "#fff" : C.muted} />
      </Pressable>
    </Row>
  );
}

function RestTimer({ endsAt, onDone, onAdjust }: { endsAt: number; onDone: () => void; onAdjust: (deltaSec: number) => void }) {
  const [now, setNow] = useState(nowMs);
  useEffect(() => {
    const t = setInterval(() => setNow(nowMs()), 250);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const finished = left === 0;
  useEffect(() => {
    if (!finished) return;
    // Acabou agora com o app aberto: vibra (o som vem da notificação). Se voltou ao app depois, só fecha.
    if (nowMs() - endsAt < 2000) restEndHaptics();
    const t = setTimeout(onDone, 4000);
    return () => clearTimeout(t);
  }, [finished, endsAt, onDone]);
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
function FinishSheet({ workout, onClose, onFinished }: {
  workout: Workout; onClose: () => void; onFinished: (done: number, total: number) => void;
}) {
  // Ao abrir: marca o que já tem série registrada (ou o que foi marcado antes)
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(workout.session?.done ?? workout.items.filter((i) => i.logged.length > 0).map((i) => i.exercise_id)));
  const [busy, setBusy] = useState(false);

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = selected.size === workout.items.length;

  const finish = async () => {
    setBusy(true);
    try {
      const r = await send<{ first_set_at: string | null; name: string }>("/api/workout/finish",
        { date: workout.date, exercise_ids: [...selected] }, { key: `finish ${workout.date}` });
      // Grava a musculação no app Saúde (da primeira série até agora), se estiver conectado
      if (r.data?.first_set_at && workout.date === isoDate())
        saveWorkoutToHealth(new Date(new Date(r.data.first_set_at).getTime() - 5 * 60_000), new Date(), r.data.name).catch(() => {});
      onFinished(selected.size, workout.items.length);
      if (r.queued) Alert.alert("Sem conexão", "O treino foi finalizado no celular e será enviado quando o sinal voltar.");
    } catch (e) { Alert.alert("Erro", (e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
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
