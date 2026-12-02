import { useCallback, useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, Text, TextInput, View, type ScrollViewInstance } from "react-native";
import { useFocusEffect } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { api, type CoachMsg } from "@/lib/api";
import { withAi } from "@/lib/consent";
import { C, Chip, ErrorBox, Icon, Loading, Row } from "@/components/ui";
import { ProposalCard } from "@/components/ProposalCard";

const QUICK = [
  "Quero priorizar um grupo muscular: ajuste meu treino",
  "Revise minha semana de treino e diga o que ajustar",
  "Minhas calorias estão certas pelo peso e cintura?",
  "Monte um cardápio de amanhã batendo a proteína",
  "Qual exercício está estagnado e como destravar?",
  "Compare minhas fotos e diga se estou evoluindo",
];

export default function CoachScreen() {
  const [msgs, setMsgs] = useState<CoachMsg[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [photos, setPhotos] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const headerHeight = useHeaderHeight();

  const load = useCallback(async () => {
    try { setError(null); setMsgs(await api<CoachMsg[]>("/api/coach/messages")); } catch (e) { setError((e as Error).message); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const send = async (message: string) => {
    if (!message.trim() || sending) return;
    const withPhotos = photos || /foto/i.test(message);
    setText("");
    setSending(true);
    setMsgs((m) => [...(m ?? []), { id: -Date.now(), role: "user", content: message, created_at: "" }]);
    try {
      const ok = await withAi(() => api("/api/coach", { body: { message, includePhotos: withPhotos }, timeoutMs: 120000 }).then(() => true));
      if (!ok) setText(message); // não autorizou a IA: devolve o texto para o campo
      await load();
    } catch (e) {
      Alert.alert("Coach indisponível", (e as Error).message);
      await load();
    } finally {
      setSending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={headerHeight}>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 10 }}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
        {error ? <ErrorBox message={error} onRetry={load} /> : !msgs ? <Loading /> : (
          <>
            {msgs.length === 0 && (
              <Text style={{ color: C.muted, fontSize: 15, lineHeight: 21 }}>
                Eu leio seus treinos, peso, cintura, dieta e (se você quiser) suas fotos, e sugiro ajustes. Diga o que quer priorizar e eu monto a mudança no seu treino: você revisa e aplica com um toque. Tente uma pergunta pronta:
              </Text>
            )}
            {msgs.map((m) => (
              <View key={m.id} style={{ gap: 8 }}>
                <View style={{
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%",
                  backgroundColor: m.role === "user" ? C.primary : C.card, borderRadius: 18, padding: 12, paddingHorizontal: 14,
                }}>
                  <Text style={{ color: m.role === "user" ? C.onPrimary : C.text, fontSize: 15, lineHeight: 21 }} selectable>{m.content}</Text>
                </View>
                {m.proposal ? <ProposalCard proposal={m.proposal} onChange={load} /> : null}
              </View>
            ))}
            {sending && <Text style={{ color: C.muted }}>Coach analisando seus dados…</Text>}
            {msgs.length > 0 && !sending && (
              <Pressable onPress={() => Alert.alert("Limpar conversa?", "", [
                { text: "Cancelar", style: "cancel" },
                { text: "Limpar", style: "destructive", onPress: async () => { await api("/api/coach/messages", { method: "DELETE" }); load(); } },
              ])}>
                <Text style={{ color: C.muted, textAlign: "center", fontSize: 12, marginTop: 8 }}>Limpar conversa</Text>
              </Pressable>
            )}
          </>
        )}
      </ScrollView>

      <View style={{ borderTopWidth: 0.5, borderTopColor: C.border, padding: 12, gap: 10, backgroundColor: C.card }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {QUICK.map((q) => <Chip key={q} label={q} onPress={() => send(q)} />)}
        </ScrollView>
        <Row>
          <Text style={{ color: C.muted, fontSize: 12 }}>Enviar fotos</Text>
          <Switch value={photos} onValueChange={setPhotos} trackColor={{ true: C.primary }} />
        </Row>
        <Row>
          <TextInput value={text} onChangeText={setText} placeholder="Pergunte ao coach…" placeholderTextColor={C.muted} multiline
            style={{ flex: 1, color: C.text, backgroundColor: C.cardAlt, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 10, maxHeight: 120, fontSize: 16 }} />
          <Pressable onPress={() => send(text)} disabled={sending || !text.trim()}
            style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.primary, alignItems: "center", justifyContent: "center", opacity: sending || !text.trim() ? 0.3 : 1 }}>
            <Icon name="arrow-up" size={20} color={C.onPrimary} />
          </Pressable>
        </Row>
      </View>
    </KeyboardAvoidingView>
  );
}
