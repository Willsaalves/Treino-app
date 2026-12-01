import { Text, View } from "react-native";
import { WEEKDAYS } from "@/lib/api";
import type { Plan } from "@/lib/questions";
import { ExerciseThumb } from "./ExerciseMedia";
import { C, Card, H2, Icon, Label, Row } from "./ui";

/** Mostra o plano gerado: o porquê das escolhas e os treinos de cada dia. */
export function PlanPreview({ plan }: { plan: Plan }) {
  return (
    <View style={{ gap: 14 }}>
      <Card>
        <H2>Por que este treino</H2>
        {plan.summary.map((s, i) => (
          <Row key={i} style={{ alignItems: "flex-start" }}>
            <Icon name="checkmark" size={16} color={C.green} />
            <Text style={{ color: C.muted, fontSize: 14, lineHeight: 20, flex: 1 }}>{s}</Text>
          </Row>
        ))}
      </Card>
      {plan.days.map((d) => (
        <Card key={d.weekday}>
          <View style={{ gap: 2 }}>
            <Label>{WEEKDAYS[d.weekday]}</Label>
            <H2>{d.name}</H2>
          </View>
          {d.items.map((it) => (
            <Row key={it.exercise_id} style={{ gap: 12 }}>
              <ExerciseThumb images={it.images} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontSize: 15, fontWeight: "500" }}>{it.name}</Text>
                <Text style={{ color: C.muted, fontSize: 13 }}>{it.sets} séries · {it.rep_min}–{it.rep_max} reps</Text>
              </View>
            </Row>
          ))}
        </Card>
      ))}
    </View>
  );
}
