import { useCallback, useEffect, useState } from "react";
import { Alert, Image, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { addDays, api, isoDate, photoSource, type PhotoAnalysis, type Progress } from "@/lib/api";
import { withAi } from "@/lib/consent";
import { saveWeightToHealth } from "@/lib/health";
import { LineChart } from "@/components/LineChart";
import { Markdown } from "@/components/Markdown";
import { DEFAULT_REMINDER, loadPhotoReminder, savePhotoReminder, type PhotoReminder } from "@/lib/notify";
import { Button, C, Card, Chip, ErrorBox, H2, Icon, Input, Loading, P, Row, Screen } from "@/components/ui";

const POSES = ["frente", "lado", "costas"] as const;
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"]; // índice + 1 = weekday do lembrete (1 = domingo)
const TIMES = [[6, 0], [6, 30], [7, 0], [7, 30], [8, 0], [9, 0]] as const;
const TIPS = [
  "**Quando:** 1 vez por semana, no mesmo dia, logo ao acordar: depois de ir ao banheiro e antes de comer ou beber.",
  "**Por quê de manhã:** em jejum o corpo está sem inchaço da comida e do sal do dia, então as fotos ficam comparáveis.",
  "**Luz:** mesmo lugar e mesma luz. Melhor luz natural de frente (janela) ou a mesma lâmpada; evite luz só de cima.",
  "**Câmera:** apoiada na altura do umbigo, a ~2 m, com timer de 10 s. Mesmo zoom e enquadramento (da cabeça aos joelhos).",
  "**Corpo:** mesma roupa, postura relaxada e natural (sem contrair nem encolher a barriga). Frente, lado e costas.",
  "**Depois:** pese-se no mesmo momento e meça a cintura; aí peça a análise da IA.",
];

/** Segunda-feira da semana de uma data. */
function mondayOf(date: string) {
  const dow = new Date(date + "T12:00:00").getDay();
  return addDays(date, dow === 0 ? -6 : 1 - dow);
}

const fmt = (d: string) => d.slice(5).split("-").reverse().join("/");

export default function ProgressScreen() {
  const [p, setP] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weight, setWeight] = useState("");
  const [waist, setWaist] = useState("");
  const [pose, setPose] = useState<"frente" | "lado" | "costas">("frente");
  const [uploading, setUploading] = useState(false);
  const [compare, setCompare] = useState(false);
  const [analyses, setAnalyses] = useState<PhotoAnalysis[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [showOld, setShowOld] = useState(false);
  const [showTips, setShowTips] = useState(false);
  const [reminder, setReminder] = useState<PhotoReminder>(DEFAULT_REMINDER);
  useEffect(() => { loadPhotoReminder().then(setReminder); }, []);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [prog, an] = await Promise.all([api<Progress>("/api/progress"), api<PhotoAnalysis[]>("/api/photos/analyses").catch(() => [])]);
      setP(prog); setAnalyses(an);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const saveMetric = async () => {
    const w = weight ? Number(weight.replace(",", ".")) : null;
    const c = waist ? Number(waist.replace(",", ".")) : null;
    if (w == null && c == null) return;
    await api("/api/metrics", { body: { date: isoDate(), weight: w, waist: c } });
    if (w != null) saveWeightToHealth(w).catch(() => {});
    setWeight(""); setWaist("");
    load();
  };

  const addPhoto = async (fromCamera: boolean) => {
    const perm = fromCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert("Permissão negada", "Libere o acesso nas configurações do celular.");
    // base64: o fetch desta versão do Expo não envia arquivo por { uri } em FormData
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, base64: true };
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled) return;
    const asset = res.assets[0];
    if (!asset.base64) return Alert.alert("Erro", "Não consegui ler a foto. Tente de novo.");
    setUploading(true);
    try {
      await api("/api/photos", { body: { image_base64: asset.base64, mime: asset.mimeType ?? "image/jpeg", date: isoDate(), pose }, timeoutMs: 120000 });
      const prog = await api<Progress>("/api/progress");
      setP(prog);
      // Próxima pose que falta na semana; semana completa → oferece a análise
      const monday = mondayOf(isoDate());
      const missing = POSES.filter((x) => !prog.photos.some((ph) => ph.pose === x && ph.date >= monday));
      if (missing.length) setPose(missing[0]);
      else Alert.alert("Fotos da semana completas ✅", "Quer que a IA compare com as semanas anteriores e diga o que melhorar?", [
        { text: "Depois", style: "cancel" },
        { text: "Analisar agora", onPress: analyze },
      ]);
    }
    catch (e) { Alert.alert("Erro", (e as Error).message); }
    finally { setUploading(false); }
  };

  const removePhoto = (id: number) => Alert.alert("Apagar foto?", "", [
    { text: "Cancelar", style: "cancel" },
    { text: "Apagar", style: "destructive", onPress: async () => { await api(`/api/photos/${id}`, { method: "DELETE" }); load(); } },
  ]);

  const analyze = async () => {
    setAnalyzing(true);
    try {
      const a = await withAi(() => api<PhotoAnalysis>("/api/photos/analyze", { method: "POST", timeoutMs: 180000 }));
      if (a) setAnalyses((list) => [a, ...list]);
      setShowOld(false);
    } catch (e) { Alert.alert("Não deu para analisar", (e as Error).message); }
    finally { setAnalyzing(false); }
  };

  const updateReminder = async (next: PhotoReminder) => {
    setReminder(next);
    const ok = await savePhotoReminder(next);
    if (!ok) {
      setReminder({ ...next, enabled: false });
      Alert.alert("Notificações desativadas", "Libere as notificações do Expo Go nos Ajustes do iPhone para receber o lembrete.");
    }
  };

  const removeAnalysis = (id: number) => Alert.alert("Apagar análise?", "", [
    { text: "Cancelar", style: "cancel" },
    { text: "Apagar", style: "destructive", onPress: async () => { await api(`/api/photos/analyses/${id}`, { method: "DELETE" }); setAnalyses((l) => l.filter((a) => a.id !== id)); } },
  ]);

  if (error) return <Screen><ErrorBox message={error} onRetry={load} /></Screen>;
  if (!p) return <Screen><Loading /></Screen>;

  const weekly = [...p.weekly].reverse();
  const wPoints = weekly.filter((w) => w.avg_weight != null).map((w) => ({ label: fmt(w.week), value: w.avg_weight! }));
  const cPoints = weekly.filter((w) => w.waist != null).map((w) => ({ label: fmt(w.week), value: w.waist! }));
  const lastTwo = p.weekly.filter((w) => w.avg_weight != null).slice(0, 2);
  const delta = lastTwo.length === 2 ? lastTwo[0].avg_weight! - lastTwo[1].avg_weight! : null;

  const monday = mondayOf(isoDate());
  const weekDone = POSES.filter((x) => p.photos.some((ph) => ph.pose === x && ph.date >= monday));
  const lastPhoto = p.photos[0]?.date;
  const byPose = p.photos.filter((ph) => ph.pose === pose);
  const first = byPose[byPose.length - 1], latest = byPose[0];

  return (
    <Screen>
      <Card>
        <H2>Registrar hoje</H2>
        <P muted style={{ fontSize: 14 }}>Peso: 3 vezes por semana, ao acordar. Cintura: 1 vez por semana, na altura do umbigo.</P>
        <Row>
          <View style={{ flex: 1 }}><Input label="Peso (kg)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="77,8" /></View>
          <View style={{ flex: 1 }}><Input label="Cintura (cm)" value={waist} onChangeText={setWaist} keyboardType="decimal-pad" placeholder="88" /></View>
        </Row>
        <Button title="Salvar" onPress={saveMetric} />
      </Card>

      <Card>
        <Row style={{ justifyContent: "space-between" }}>
          <H2>Peso (média semanal)</H2>
          {delta != null && (
            <Text style={{ color: delta <= 0 ? C.green : C.yellow, fontWeight: "700" }}>{delta > 0 ? "+" : ""}{delta.toFixed(1)} kg</Text>
          )}
        </Row>
        <LineChart points={wPoints} unit="kg" />
      </Card>

      <Card>
        <H2>Cintura</H2>
        <LineChart points={cPoints} unit="cm" />
      </Card>

      <Card>
        <Row style={{ justifyContent: "space-between" }}>
          <H2>Fotos da semana</H2>
          <Text style={{ color: weekDone.length === 3 ? C.green : C.muted, fontWeight: "700" }}>{weekDone.length}/3</Text>
        </Row>
        <P muted style={{ fontSize: 14 }}>
          {weekDone.length === 3 ? "Semana completa! Peça a análise da IA abaixo."
            : lastPhoto ? `Faltam: ${POSES.filter((x) => !weekDone.includes(x)).join(", ")}. Última foto em ${fmt(lastPhoto)}.`
            : "Uma vez por semana: frente, lado e costas. Veja abaixo o melhor horário."}
        </P>
        <Row>
          {POSES.map((x) => (
            <Chip key={x} label={`${weekDone.includes(x) ? "✓ " : ""}${x[0].toUpperCase() + x.slice(1)}`} active={pose === x} onPress={() => setPose(x)} />
          ))}
        </Row>
        <Row>
          <Button title="Câmera" icon="camera-outline" small onPress={() => addPhoto(true)} disabled={uploading} style={{ flex: 1 }} />
          <Button title="Galeria" icon="images-outline" small variant="secondary" onPress={() => addPhoto(false)} disabled={uploading} style={{ flex: 1 }} />
        </Row>
        {uploading && <Loading />}

        {first && latest && first.id !== latest.id && (
          <Button title={compare ? "Ver todas" : "Comparar primeira × última"} variant="secondary" small onPress={() => setCompare(!compare)} />
        )}

        {compare && first && latest ? (
          <Row style={{ alignItems: "flex-start" }}>
            {[first, latest].map((ph) => (
              <View key={ph.id} style={{ flex: 1, gap: 4 }}>
                <Image source={photoSource(ph.filename)} style={{ width: "100%", aspectRatio: 3 / 4, borderRadius: 14 }} />
                <Text style={{ color: C.muted, textAlign: "center" }}>{fmt(ph.date)}</Text>
              </View>
            ))}
          </Row>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {byPose.map((ph) => (
              <Pressable key={ph.id} onLongPress={() => removePhoto(ph.id)} style={{ gap: 4 }}>
                <Image source={photoSource(ph.filename)} style={{ width: 120, height: 160, borderRadius: 14, backgroundColor: C.cardAlt }} />
                <Text style={{ color: C.muted, textAlign: "center", fontSize: 12 }}>{fmt(ph.date)}</Text>
              </Pressable>
            ))}
            {byPose.length === 0 && <P muted>Nenhuma foto de {pose} ainda.</P>}
          </ScrollView>
        )}
        {byPose.length > 0 && <P muted style={{ fontSize: 12 }}>Segure uma foto para apagar.</P>}

        <Pressable onPress={() => setShowTips(!showTips)} hitSlop={6}>
          <Row>
            <Icon name="sunny-outline" size={18} color={C.accent} />
            <Text style={{ color: C.text, fontWeight: "700", flex: 1 }}>Melhor horário e como tirar</Text>
            <Icon name={showTips ? "chevron-up" : "chevron-down"} size={18} color={C.muted} />
          </Row>
        </Pressable>
        {showTips && <Markdown text={TIPS.map((t) => `- ${t}`).join("\n")} />}

        <View style={{ backgroundColor: C.cardAlt, borderRadius: 14, padding: 12, gap: 10 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Row style={{ flex: 1 }}>
              <Icon name="alarm-outline" size={18} color={C.text} />
              <Text style={{ color: C.text, fontWeight: "700" }}>Lembrete semanal</Text>
            </Row>
            <Switch value={reminder.enabled} onValueChange={(v) => updateReminder({ ...reminder, enabled: v })} trackColor={{ true: C.primary }} />
          </Row>
          {reminder.enabled && (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {WEEKDAYS.map((w, i) => <Chip key={w} label={w} active={reminder.weekday === i + 1} onPress={() => updateReminder({ ...reminder, weekday: i + 1 })} />)}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {TIMES.map(([h, m]) => (
                  <Chip key={`${h}:${m}`} label={`${h}:${String(m).padStart(2, "0")}`} active={reminder.hour === h && reminder.minute === m}
                    onPress={() => updateReminder({ ...reminder, hour: h, minute: m })} />
                ))}
              </ScrollView>
              <P muted style={{ fontSize: 12 }}>
                Toda {WEEKDAYS[reminder.weekday - 1].toLowerCase()} às {reminder.hour}:{String(reminder.minute).padStart(2, "0")}. Escolha um horário logo depois de você acordar.
              </P>
            </>
          )}
        </View>
      </Card>

      <Card>
        <Row>
          <Icon name="sparkles" size={20} color={C.accent} />
          <H2 style={{ flex: 1 }}>Análise da IA</H2>
        </Row>
        <P muted style={{ fontSize: 14 }}>
          Compara suas fotos da semana com as de algumas semanas atrás, cruzando com peso, cintura, treinos e dieta, e diz o que focar.
        </P>
        <Button title={analyzing ? "Analisando… (até 1 min)" : weekDone.length ? "Analisar fotos da semana" : "Analisar as últimas fotos"}
          icon="sparkles-outline" onPress={analyze} disabled={analyzing || p.photos.length === 0} />
        {analyzing && <Loading />}
        {p.photos.length === 0 && <P muted style={{ fontSize: 13 }}>Tire as fotos primeiro.</P>}

        {analyses[0] && (
          <Pressable onLongPress={() => removeAnalysis(analyses[0].id)} style={{ backgroundColor: C.cardAlt, borderRadius: 14, padding: 12, gap: 6 }}>
            <Text style={{ color: C.muted, fontSize: 12, fontWeight: "600" }}>Fotos de {fmt(analyses[0].date)}</Text>
            <Markdown text={analyses[0].content} />
          </Pressable>
        )}
        {analyses.length > 1 && (
          <Button title={showOld ? "Esconder anteriores" : `Ver análises anteriores (${analyses.length - 1})`} variant="ghost" small onPress={() => setShowOld(!showOld)} />
        )}
        {showOld && analyses.slice(1).map((a) => (
          <Pressable key={a.id} onLongPress={() => removeAnalysis(a.id)} style={{ backgroundColor: C.cardAlt, borderRadius: 14, padding: 12, gap: 6 }}>
            <Text style={{ color: C.muted, fontSize: 12, fontWeight: "600" }}>Fotos de {fmt(a.date)}</Text>
            <Markdown text={a.content} />
          </Pressable>
        ))}
        {analyses.length > 0 && <P muted style={{ fontSize: 12 }}>Segure uma análise para apagar.</P>}
      </Card>

      {p.metrics.length > 0 && (
        <Card>
          <H2>Últimos registros</H2>
          {p.metrics.slice(0, 10).map((m) => (
            <Row key={m.id} style={{ justifyContent: "space-between" }}>
              <Text style={{ color: C.muted }}>{m.date.split("-").reverse().join("/")}</Text>
              <Text style={{ color: C.text }}>{m.weight != null ? `${m.weight} kg` : ""}{m.weight != null && m.waist != null ? " · " : ""}{m.waist != null ? `${m.waist} cm` : ""}</Text>
              <Pressable onPress={async () => { await api(`/api/metrics/${m.id}`, { method: "DELETE" }); load(); }} hitSlop={10}>
                <Icon name="close" size={18} color={C.muted} />
              </Pressable>
            </Row>
          ))}
        </Card>
      )}
    </Screen>
  );
}
