// Cartão da proposta de mudança na divisão, mostrado embaixo da resposta do Coach.
// Nada muda no treino sem o usuário tocar em "Aplicar"; a última aplicada pode ser desfeita.
import { useState } from "react";
import { Alert, Text, View } from "react-native";
import { router } from "expo-router";
import { api, type CoachProposal } from "@/lib/api";
import { Button, C, Icon, Row } from "@/components/ui";

const DAY = ["", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

const BADGE: Record<CoachProposal["status"], { text: string; color: string; bg: string; icon: "checkmark-circle" | "close-circle" | "arrow-undo" | "time-outline" }> = {
  pending: { text: "Aguardando você", color: C.yellow, bg: C.yellowSoft, icon: "time-outline" },
  applied: { text: "Aplicada no seu treino", color: C.green, bg: C.greenSoft, icon: "checkmark-circle" },
  discarded: { text: "Descartada", color: C.muted, bg: C.cardAlt, icon: "close-circle" },
  undone: { text: "Desfeita (treino voltou ao anterior)", color: C.muted, bg: C.cardAlt, icon: "arrow-undo" },
};

export function ProposalCard({ proposal, onChange }: { proposal: CoachProposal; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const b = BADGE[proposal.status];

  const act = async (action: "apply" | "discard" | "undo") => {
    setBusy(true);
    try {
      await api(`/api/coach/proposals/${proposal.id}/${action}`, { method: "POST" });
      onChange();
      if (action === "apply") Alert.alert("Treino atualizado", "A nova divisão já vale a partir de hoje. Se não gostar, toque em “Desfazer”.",
        [{ text: "OK" }, { text: "Ver divisão", onPress: () => router.push("/divisao") }]);
    } catch (e) {
      Alert.alert("Não deu", (e as Error).message);
      onChange();
    } finally { setBusy(false); }
  };

  const confirmApply = () => Alert.alert("Aplicar no seu treino?",
    `${proposal.days.length ? `Muda: ${proposal.days.map((d) => DAY[d.weekday]).join(", ")}.` : ""}${proposal.remove.length ? ` Vira descanso: ${proposal.remove.map((w) => DAY[w]).join(", ")}.` : ""}\n\nOs outros dias continuam iguais e o histórico de cargas é mantido. Dá para desfazer depois.`,
    [{ text: "Cancelar", style: "cancel" }, { text: "Aplicar", onPress: () => act("apply") }]);

  const confirmUndo = () => Alert.alert("Desfazer a mudança?",
    "A divisão volta exatamente como estava antes de aplicar. Mudanças feitas à mão depois disso também se perdem.",
    [{ text: "Cancelar", style: "cancel" }, { text: "Desfazer", style: "destructive", onPress: () => act("undo") }]);

  return (
    <View style={{ alignSelf: "stretch", backgroundColor: C.card, borderRadius: 18, padding: 14, gap: 10, borderWidth: 1, borderColor: C.border }}>
      <Row>
        <Icon name="barbell-outline" size={20} color={C.accent} />
        <Text style={{ flex: 1, color: C.text, fontWeight: "800", fontSize: 16 }}>{proposal.title}</Text>
      </Row>
      <Row style={{ alignSelf: "flex-start", backgroundColor: b.bg, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, gap: 4 }}>
        <Icon name={b.icon} size={14} color={b.color} />
        <Text style={{ color: b.color, fontSize: 12, fontWeight: "700" }}>{b.text}</Text>
      </Row>
      {proposal.summary ? <Text style={{ color: C.muted, fontSize: 14, lineHeight: 19 }}>{proposal.summary}</Text> : null}

      {proposal.days.map((d) => (
        <View key={d.weekday} style={{ gap: 4 }}>
          <Text style={{ color: C.text, fontWeight: "700" }}>{DAY[d.weekday]} · {d.name}</Text>
          {d.items.map((it, i) => (
            <Row key={`${it.exercise_id}-${i}`} style={{ gap: 6 }}>
              <Text style={{ color: C.muted, width: 16, fontSize: 13 }}>{i + 1}.</Text>
              <Text style={{ flex: 1, color: C.text, fontSize: 14 }}>{it.name}</Text>
              <Text style={{ color: C.muted, fontSize: 13 }}>
                {it.sets}×{it.rep_min === it.rep_max ? it.rep_min : `${it.rep_min}–${it.rep_max}`}{it.rest_sec ? ` · ${it.rest_sec}s` : ""}
              </Text>
            </Row>
          ))}
        </View>
      ))}
      {proposal.remove.length > 0 && (
        <Text style={{ color: C.text, fontSize: 14 }}>
          <Text style={{ fontWeight: "700" }}>Vira descanso: </Text>{proposal.remove.map((w) => DAY[w]).join(", ")}
        </Text>
      )}

      {proposal.status === "pending" && (
        <Row>
          <Button title="Descartar" variant="ghost" small onPress={() => act("discard")} disabled={busy} />
          <Button title={busy ? "Aplicando…" : "Aplicar no meu treino"} icon="checkmark" small onPress={confirmApply} disabled={busy} style={{ flex: 1 }} />
        </Row>
      )}
      {proposal.status === "applied" && proposal.can_undo && (
        <Button title={busy ? "Desfazendo…" : "Desfazer"} icon="arrow-undo-outline" variant="secondary" small onPress={confirmUndo} disabled={busy} />
      )}
    </View>
  );
}
