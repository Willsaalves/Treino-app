import { useState } from "react";
import { Alert, Image, Pressable, Text, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { api, type FoodEstimate, type FoodItem, type FoodLog } from "@/lib/api";
import { withAi } from "@/lib/consent";
import { Button, C, Card, Divider, H2, Icon, IconButton, Input, P, Row } from "./ui";

type Photo = { uri: string; base64: string; mime: string };

const macros = (f: { protein_g: number; carbs_g: number; fat_g: number }) => `P ${f.protein_g} g · C ${f.carbs_g} g · G ${f.fat_g} g`;

/** Registrar o que comeu: descrevendo ou pela foto (a IA estima), ou lançando os números à mão. */
export function FoodLogger({ date, onAdded }: { date: string; onAdded: () => void }) {
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [busy, setBusy] = useState(false);
  const [estimate, setEstimate] = useState<FoodEstimate | null>(null);
  const [manual, setManual] = useState(false);
  const [m, setM] = useState({ description: "", kcal: "", protein_g: "" });

  const pick = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert("Permissão negada", "Libere o acesso nas configurações do celular.");
    // base64: o fetch desta versão do Expo não envia arquivo por { uri } em FormData
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.5, base64: true };
    const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled) return;
    const a = r.assets[0];
    if (!a.base64) return Alert.alert("Erro", "Não consegui ler a foto. Tente de novo.");
    setPhoto({ uri: a.uri, base64: a.base64, mime: a.mimeType ?? "image/jpeg" });
    setEstimate(null);
  };

  const calculate = async () => {
    setBusy(true); setEstimate(null);
    try {
      const body = photo ? { text, image_base64: photo.base64, mime: photo.mime } : { text };
      const r = await withAi(() => api<FoodEstimate>("/api/diet/estimate", { body, timeoutMs: 120000 }));
      if (r) setEstimate(r);
    } catch (e) { Alert.alert("Não deu para calcular", (e as Error).message); } finally { setBusy(false); }
  };

  const removeItem = (i: number) => setEstimate((e) => {
    if (!e) return e;
    const items = e.items.filter((_, j) => j !== i);
    const totals = items.reduce((t, x) => ({ kcal: t.kcal + x.kcal, protein_g: t.protein_g + x.protein_g, carbs_g: t.carbs_g + x.carbs_g, fat_g: t.fat_g + x.fat_g }),
      { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
    return { ...e, items, totals };
  });

  const reset = () => { setText(""); setPhoto(null); setEstimate(null); };

  const addEstimate = async () => {
    if (!estimate?.items.length) return;
    const description = text.trim() || estimate.items.slice(0, 3).map((i) => i.name).join(", ");
    try {
      await api("/api/diet/foods", { body: { date, description, items: estimate.items, source: photo ? "foto" : "texto" } });
      reset(); onAdded();
    } catch (e) { Alert.alert("Erro", (e as Error).message); }
  };

  const addManual = async () => {
    try {
      await api("/api/diet/foods", { body: { date, description: m.description.trim() || "Lançamento manual", kcal: Number(m.kcal) || 0, protein_g: Number(m.protein_g) || 0 } });
      setM({ description: "", kcal: "", protein_g: "" }); setManual(false); onAdded();
    } catch (e) { Alert.alert("Erro", (e as Error).message); }
  };

  return (
    <Card>
      <Row><Icon name="sparkles-outline" size={18} color={C.accent} /><H2>Registrar comida</H2></Row>
      <P muted style={{ fontSize: 14 }}>Escreva o que comeu ou tire uma foto do prato. A IA estima as calorias e os macros.</P>

      <TextInput value={text} onChangeText={(v) => { setText(v); setEstimate(null); }} multiline placeholder="Ex.: 2 ovos mexidos, 1 pão francês e café com leite"
        placeholderTextColor={C.muted}
        style={{ backgroundColor: C.cardAlt, color: C.text, borderRadius: 12, padding: 12, minHeight: 70, fontSize: 15, textAlignVertical: "top" }} />

      {photo ? (
        <Row>
          <Image source={{ uri: photo.uri }} style={{ width: 64, height: 64, borderRadius: 12 }} />
          <Text style={{ color: C.muted, flex: 1, fontSize: 13 }}>Foto do prato anexada. Ela não fica salva, só é usada no cálculo.</Text>
          <IconButton name="close-circle" color={C.muted} onPress={() => { setPhoto(null); setEstimate(null); }} />
        </Row>
      ) : (
        <Row>
          <Button title="Tirar foto" icon="camera-outline" variant="secondary" small onPress={() => pick(true)} style={{ flex: 1 }} />
          <Button title="Galeria" icon="images-outline" variant="secondary" small onPress={() => pick(false)} style={{ flex: 1 }} />
        </Row>
      )}

      {!estimate && (
        <Button title={busy ? "Calculando…" : "Calcular com IA"} icon={busy ? undefined : "sparkles"} onPress={calculate}
          disabled={busy || (!text.trim() && !photo)} />
      )}

      {estimate && (
        <View style={{ gap: 8, backgroundColor: C.cardAlt, borderRadius: 14, padding: 12 }}>
          {estimate.items.length === 0 ? <P muted>Não consegui identificar a comida.</P> : estimate.items.map((it: FoodItem, i) => (
            <Row key={i} style={{ alignItems: "flex-start" }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontSize: 15, fontWeight: "500" }}>{it.name} <Text style={{ color: C.muted, fontWeight: "400" }}>{it.amount}</Text></Text>
                <Text style={{ color: C.muted, fontSize: 12 }}>{it.kcal} kcal · {macros(it)}</Text>
              </View>
              <IconButton name="close" size={16} color={C.muted} onPress={() => removeItem(i)} />
            </Row>
          ))}
          {estimate.items.length > 0 && (
            <>
              <Divider />
              <Row style={{ justifyContent: "space-between" }}>
                <Text style={{ color: C.text, fontWeight: "700" }}>Total: {estimate.totals.kcal} kcal</Text>
                <Text style={{ color: C.muted, fontSize: 13 }}>{macros(estimate.totals)}</Text>
              </Row>
            </>
          )}
          {estimate.notes ? <Text style={{ color: C.muted, fontSize: 12 }}>{estimate.notes}</Text> : null}
          <Text style={{ color: C.muted, fontSize: 11 }}>Valores estimados. Remova o que não comeu antes de adicionar.</Text>
          <Row>
            <Button title="Adicionar ao dia" icon="add" small onPress={addEstimate} disabled={!estimate.items.length} style={{ flex: 1 }} />
            <Button title="Descartar" variant="ghost" small onPress={() => setEstimate(null)} />
          </Row>
        </View>
      )}

      <Pressable onPress={() => setManual(!manual)} hitSlop={8}>
        <Text style={{ color: C.muted, fontSize: 13, fontWeight: "600" }}>{manual ? "Fechar lançamento manual" : "Ou lançar os números à mão"}</Text>
      </Pressable>
      {manual && (
        <View style={{ gap: 10 }}>
          <Input label="O que foi" value={m.description} onChangeText={(description) => setM({ ...m, description })} placeholder="Ex.: Barra de proteína" />
          <Row>
            <View style={{ flex: 1 }}><Input label="Calorias" value={m.kcal} onChangeText={(kcal) => setM({ ...m, kcal })} keyboardType="number-pad" /></View>
            <View style={{ flex: 1 }}><Input label="Proteína (g)" value={m.protein_g} onChangeText={(protein_g) => setM({ ...m, protein_g })} keyboardType="number-pad" /></View>
          </Row>
          <Button title="Adicionar" variant="secondary" small onPress={addManual} disabled={!m.kcal && !m.protein_g} />
        </View>
      )}
    </Card>
  );
}

/** Lista do que foi registrado no dia. */
export function FoodList({ foods, onDelete }: { foods: FoodLog[]; onDelete: (id: number) => void }) {
  if (!foods.length) return null;
  const icon = { foto: "camera-outline", texto: "chatbubble-outline", manual: "create-outline" } as const;
  return (
    <Card style={{ gap: 0, paddingVertical: 8 }}>
      <H2 style={{ paddingVertical: 6 }}>Registrado hoje</H2>
      {foods.map((f, i) => (
        <View key={f.id}>
          {i > 0 && <Divider />}
          <Row style={{ paddingVertical: 10, gap: 12 }}>
            <Icon name={icon[f.source]} size={18} color={C.muted} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontSize: 15 }} numberOfLines={2}>{f.description}</Text>
              <Text style={{ color: C.muted, fontSize: 12 }}>{f.kcal} kcal · {macros(f)}</Text>
            </View>
            <IconButton name="trash-outline" size={18} color={C.muted} onPress={() => Alert.alert("Apagar registro?", f.description, [
              { text: "Cancelar", style: "cancel" },
              { text: "Apagar", style: "destructive", onPress: () => onDelete(f.id) },
            ])} />
          </Row>
        </View>
      ))}
    </Card>
  );
}
