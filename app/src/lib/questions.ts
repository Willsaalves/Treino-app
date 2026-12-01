import type { IconName } from "@/components/ui";

// Questionário que monta o treino (as regras ficam no servidor: server/src/generator.ts)
export type Answers = {
  goal: string; level: string; days: number; minutes: number;
  equipment: string; focus: string; limits: string[];
};

export const DEFAULT_ANSWERS: Answers = {
  goal: "hipertrofia", level: "iniciante", days: 3, minutes: 60, equipment: "academia", focus: "equilibrado", limits: [],
};

export type Question = {
  key: keyof Answers; title: string; hint?: string; multi?: boolean;
  options: { v: string | number; label: string; sub?: string; icon?: IconName }[];
};

export const QUESTIONS: Question[] = [
  { key: "goal", title: "Qual é o seu objetivo?", options: [
    { v: "hipertrofia", label: "Ganhar massa", sub: "Músculos maiores e mais definidos", icon: "barbell-outline" },
    { v: "emagrecimento", label: "Emagrecer", sub: "Perder gordura mantendo a massa muscular", icon: "flame-outline" },
    { v: "forca", label: "Ficar mais forte", sub: "Cargas maiores nos exercícios principais", icon: "trending-up-outline" },
    { v: "saude", label: "Saúde e disposição", sub: "Condicionamento e qualidade de vida", icon: "heart-outline" } ] },
  { key: "level", title: "Há quanto tempo você treina?", options: [
    { v: "iniciante", label: "Estou começando", sub: "Menos de 6 meses", icon: "leaf-outline" },
    { v: "intermediario", label: "Já treino", sub: "De 6 meses a 2 anos", icon: "fitness-outline" },
    { v: "avancado", label: "Treino há bastante tempo", sub: "Mais de 2 anos", icon: "trophy-outline" } ] },
  { key: "days", title: "Quantos dias por semana você pode treinar?", options: [2, 3, 4, 5, 6].map((d) => ({
    v: d, label: `${d} dias`,
    sub: { 2: "Corpo inteiro", 3: "Corpo inteiro ou Empurrar / Puxar / Pernas", 4: "Superior / Inferior", 5: "Empurrar / Puxar / Pernas + Superior / Inferior", 6: "Empurrar / Puxar / Pernas 2×" }[d],
  })) },
  { key: "minutes", title: "Quanto tempo você tem por treino?", options: [
    { v: 45, label: "Cerca de 45 min", icon: "time-outline" },
    { v: 60, label: "Cerca de 1 hora", icon: "time-outline" },
    { v: 75, label: "1 hora e 15 ou mais", icon: "time-outline" } ] },
  { key: "equipment", title: "Onde você vai treinar?", options: [
    { v: "academia", label: "Academia", sub: "Máquinas, polias, barras e halteres", icon: "business-outline" },
    { v: "halteres", label: "Em casa", sub: "Só halteres, banco e peso do corpo", icon: "home-outline" } ] },
  { key: "focus", title: "Quer priorizar alguma parte do corpo?", options: [
    { v: "equilibrado", label: "Corpo todo por igual", icon: "body-outline" },
    { v: "superior", label: "Peito e costas", icon: "shirt-outline" },
    { v: "pernas", label: "Pernas e glúteos", icon: "walk-outline" },
    { v: "v", label: "Ombros e costas largas (shape em V)", icon: "triangle-outline" },
    { v: "bracos", label: "Braços", icon: "hand-left-outline" } ] },
  { key: "limits", title: "Sente dor ou tem lesão em algum lugar?", hint: "Opcional. Marque quantos quiser: o treino evita exercícios de risco.", multi: true, options: [
    { v: "joelho", label: "Joelho" }, { v: "lombar", label: "Lombar" }, { v: "ombro", label: "Ombro" } ] },
];

export type PlanDay = {
  weekday: number; name: string;
  items: { exercise_id: string; name: string; muscle: string; sets: number; rep_min: number; rep_max: number; notes: string | null; images: string[] }[];
};
export type Plan = { answers: Answers; days: PlanDay[]; summary: string[] };

export function toggleAnswer(a: Answers, q: Question, v: string | number): Answers {
  if (!q.multi) return { ...a, [q.key]: v };
  const cur = a.limits;
  return { ...a, limits: cur.includes(v as string) ? cur.filter((x) => x !== v) : [...cur, v as string] };
}

export const isSelected = (a: Answers, q: Question, v: string | number) =>
  q.multi ? a.limits.includes(v as string) : a[q.key] === v;
