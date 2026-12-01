// Gerador de treino por regras (sem IA).
// A partir das respostas do questionário escolhe a divisão, os exercícios, as séries e as faixas de repetição.

export type Goal = "hipertrofia" | "forca" | "emagrecimento" | "saude";
export type Level = "iniciante" | "intermediario" | "avancado";
export type Equipment = "academia" | "halteres";
export type Focus = "equilibrado" | "superior" | "pernas" | "v" | "bracos";
export type Limit = "joelho" | "lombar" | "ombro";

export type Answers = {
  goal: Goal;
  level: Level;
  days: number;       // 2–6
  minutes: number;    // 45 | 60 | 75
  equipment: Equipment;
  focus: Focus;
  limits: Limit[];
};

export type PlanItem = { exercise_id: string; sets: number; rep_min: number; rep_max: number; notes: string | null };
export type PlanDay = { weekday: number; name: string; items: PlanItem[] };
export type Plan = { days: PlanDay[]; summary: string[] };

// ---------- Validação ----------
const pick = <T extends string>(v: unknown, opts: readonly T[], def: T): T => (opts.includes(v as T) ? (v as T) : def);

export function normalizeAnswers(raw: any): Answers {
  const r = raw ?? {};
  return {
    goal: pick(r.goal, ["hipertrofia", "forca", "emagrecimento", "saude"] as const, "hipertrofia"),
    level: pick(r.level, ["iniciante", "intermediario", "avancado"] as const, "iniciante"),
    days: Math.min(6, Math.max(2, Math.round(Number(r.days) || 3))),
    minutes: [45, 60, 75].includes(Number(r.minutes)) ? Number(r.minutes) : 60,
    equipment: pick(r.equipment, ["academia", "halteres"] as const, "academia"),
    focus: pick(r.focus, ["equilibrado", "superior", "pernas", "v", "bracos"] as const, "equilibrado"),
    limits: Array.isArray(r.limits) ? [...new Set(r.limits.filter((l: unknown) => ["joelho", "lombar", "ombro"].includes(l as string)))] as Limit[] : [],
  };
}

// ---------- Banco de opções por grupo (ordem = preferência) ----------
type Group =
  | "peito" | "peitoSup" | "peitoIso" | "costasVert" | "costasHoriz" | "costasIso"
  | "ombroPress" | "ombroLat" | "ombroPost" | "trapezio" | "biceps" | "triceps"
  | "quad" | "quadIso" | "post" | "postIso" | "gluteo" | "panturrilha" | "core";

const POOLS: Record<Group, string[]> = {
  peito:       ["supino-reto", "supino-reto-halter", "chest-press", "supino-smith", "flexao"],
  peitoSup:    ["supino-inclinado-halter", "supino-inclinado-maquina", "supino-smith-inclinado"],
  peitoIso:    ["crucifixo-polia", "crucifixo-maquina", "crossover"],
  costasVert:  ["puxada-aberta", "barra-fixa", "puxada-neutra"],
  costasHoriz: ["remada-curvada", "remada-baixa", "remada-unilateral"],
  costasIso:   ["pullover-polia"],
  ombroPress:  ["desenvolvimento-halter", "desenvolvimento-maquina"],
  ombroLat:    ["elevacao-lateral", "elevacao-lateral-polia", "elevacao-lateral-maquina"],
  ombroPost:   ["face-pull", "crucifixo-inverso"],
  trapezio:    ["encolhimento"],
  biceps:      ["rosca-direta", "rosca-martelo", "rosca-scott"],
  triceps:     ["triceps-corda", "triceps-frances", "triceps-barra"],
  quad:        ["agachamento", "leg-press", "hack", "agachamento-goblet", "afundo-bulgaro"],
  quadIso:     ["cadeira-extensora", "afundo-bulgaro"],
  post:        ["stiff", "elevacao-pelvica"],
  postIso:     ["mesa-flexora"],
  gluteo:      ["elevacao-pelvica", "afundo-bulgaro"],
  panturrilha: ["panturrilha"],
  core:        ["abdominal-polia", "elevacao-pernas", "prancha"],
};

// Só halteres, banco e peso corporal
const HOME = new Set([
  "supino-reto-halter", "supino-inclinado-halter", "flexao", "barra-fixa", "remada-unilateral",
  "desenvolvimento-halter", "elevacao-lateral", "crucifixo-inverso", "encolhimento", "rosca-martelo",
  "triceps-frances", "agachamento-goblet", "afundo-bulgaro", "stiff", "elevacao-pelvica",
  "panturrilha", "prancha", "elevacao-pernas",
]);

const AVOID: Record<Limit, Set<string>> = {
  joelho: new Set(["agachamento", "hack", "afundo-bulgaro"]),
  lombar: new Set(["agachamento", "remada-curvada", "stiff"]),
  ombro:  new Set(["supino-reto", "supino-smith", "desenvolvimento-halter", "desenvolvimento-maquina", "barra-fixa", "triceps-frances"]),
};

const CAUTION: Record<Limit, { ids: Set<string>; note: string }> = {
  joelho: { ids: new Set(["leg-press", "cadeira-extensora", "agachamento-goblet"]), note: "Joelho: amplitude confortável, sem dor." },
  lombar: { ids: new Set(["elevacao-pelvica", "remada-unilateral", "elevacao-pernas", "leg-press"]), note: "Lombar: coluna neutra, sem arredondar." },
  ombro:  { ids: new Set(["elevacao-lateral", "elevacao-lateral-polia", "elevacao-lateral-maquina", "supino-reto-halter", "supino-inclinado-halter", "chest-press", "flexao"]), note: "Ombro: só até onde não doer; cotovelos a ~45°." },
};

// ---------- Modelos de sessão ----------
// prio 1 = essencial, 3 = sai primeiro se faltar tempo. `alt` desloca a escolha no grupo (variedade entre dias).
type Slot = { g: Group; prio: number; alt?: number };

const TEMPLATES = {
  full: (v: number): Slot[] => v % 2 === 0
    ? [{ g: "quad", prio: 1 }, { g: "costasHoriz", prio: 1 }, { g: "peito", prio: 1 }, { g: "post", prio: 2 },
       { g: "ombroLat", prio: 2 }, { g: "biceps", prio: 3 }, { g: "triceps", prio: 3 }, { g: "core", prio: 3 }]
    : [{ g: "quad", prio: 1, alt: 1 }, { g: "costasVert", prio: 1 }, { g: "peitoSup", prio: 1 }, { g: "gluteo", prio: 2 },
       { g: "ombroPress", prio: 2 }, { g: "ombroPost", prio: 3 }, { g: "panturrilha", prio: 3 }, { g: "core", prio: 3, alt: 1 }],
  push: (v: number): Slot[] => [
    { g: v % 2 ? "peitoSup" : "peito", prio: 1, alt: v }, { g: v % 2 ? "peito" : "peitoSup", prio: 1, alt: v },
    { g: "ombroPress", prio: 2, alt: v }, { g: "ombroLat", prio: 1, alt: v }, { g: "peitoIso", prio: 2, alt: v },
    { g: "triceps", prio: 2, alt: v }, { g: "triceps", prio: 3, alt: v + 1 }],
  pull: (v: number): Slot[] => [
    { g: "costasVert", prio: 1, alt: v }, { g: "costasHoriz", prio: 1, alt: v }, { g: "costasHoriz", prio: 2, alt: v + 1 },
    { g: "ombroPost", prio: 2, alt: v }, { g: "biceps", prio: 1, alt: v }, { g: "biceps", prio: 3, alt: v + 1 },
    { g: v % 2 ? "costasIso" : "trapezio", prio: 3 }],
  legs: (v: number): Slot[] => [
    { g: "quad", prio: 1, alt: v }, { g: "post", prio: 1, alt: v }, { g: "quadIso", prio: 2 }, { g: "postIso", prio: 2 },
    { g: "panturrilha", prio: 2 }, { g: "gluteo", prio: 3, alt: v }, { g: "core", prio: 3, alt: v }],
  upper: (v: number): Slot[] => [
    { g: v % 2 ? "peitoSup" : "peito", prio: 1, alt: v }, { g: "costasVert", prio: 1, alt: v }, { g: "costasHoriz", prio: 1, alt: v },
    { g: v % 2 ? "ombroPress" : "peitoSup", prio: 2, alt: v }, { g: "ombroLat", prio: 1, alt: v },
    { g: "biceps", prio: 2, alt: v }, { g: "triceps", prio: 2, alt: v }, { g: "ombroPost", prio: 3, alt: v }],
  lower: (v: number): Slot[] => [
    { g: "quad", prio: 1, alt: v }, { g: "post", prio: 1, alt: v }, { g: v % 2 ? "gluteo" : "quadIso", prio: 2, alt: v },
    { g: "postIso", prio: 2 }, { g: "panturrilha", prio: 2 }, { g: "core", prio: 3, alt: v }],
} satisfies Record<string, (v: number) => Slot[]>;
type Kind = keyof typeof TEMPLATES;

const DAY_NAME: Record<Kind, string> = {
  full: "Corpo inteiro", push: "Empurrar: peito, ombro e tríceps", pull: "Puxar: costas e bíceps",
  legs: "Pernas e abdômen", upper: "Superior", lower: "Inferior",
};

function chooseSplit(a: Answers): { kinds: Kind[]; weekdays: number[]; why: string } {
  switch (a.days) {
    case 2: return { kinds: ["full", "full"], weekdays: [1, 4], why: "2 dias: corpo inteiro A/B, para treinar cada músculo 2× por semana." };
    case 3:
      if (a.level === "iniciante" || a.goal === "emagrecimento" || a.goal === "saude")
        return { kinds: ["full", "full", "full"], weekdays: [1, 3, 5], why: "3 dias: corpo inteiro A/B/A. Mais frequência por músculo e mais gasto calórico." };
      return { kinds: ["push", "pull", "legs"], weekdays: [1, 3, 5], why: "3 dias: Empurrar / Puxar / Pernas. Mais volume por músculo em cada sessão." };
    case 4: return { kinds: ["upper", "lower", "upper", "lower"], weekdays: [1, 2, 4, 5], why: "4 dias: Superior / Inferior 2×. Cada músculo treinado 2× por semana." };
    case 5: return { kinds: ["push", "pull", "legs", "upper", "lower"], weekdays: [1, 2, 3, 4, 5], why: "5 dias: Empurrar / Puxar / Pernas + Superior / Inferior." };
    default: return { kinds: ["push", "pull", "legs", "push", "pull", "legs"], weekdays: [1, 2, 3, 4, 5, 6], why: "6 dias: Empurrar / Puxar / Pernas 2×, com domingo de descanso." };
  }
}

const FOCUS_GROUPS: Record<Focus, Group[]> = {
  equilibrado: [],
  superior: ["peito", "peitoSup", "costasVert", "costasHoriz"],
  pernas: ["quad", "post", "gluteo", "quadIso"],
  v: ["ombroLat", "costasVert", "ombroPost"],
  bracos: ["biceps", "triceps"],
};
const FOCUS_TEXT: Record<Focus, string> = {
  equilibrado: "Foco equilibrado: volume distribuído entre todos os grupos.",
  superior: "Foco na parte superior: +1 série em peito e costas.",
  pernas: "Foco em pernas e glúteos: +1 série nos exercícios de perna, que nunca saem do treino.",
  v: "Foco no shape em V: +1 série em ombro lateral, posterior e puxadas.",
  bracos: "Foco em braços: +1 série em bíceps e tríceps, que nunca saem do treino.",
};

function reps(a: Answers, compound: boolean): [number, number] {
  switch (a.goal) {
    case "forca": return compound ? [4, 6] : [8, 12];
    case "hipertrofia": return compound ? [6, 10] : [10, 15];
    case "emagrecimento": return compound ? [8, 12] : [12, 15];
    case "saude": return compound ? [10, 12] : [12, 15];
  }
}

function baseSets(a: Answers, compound: boolean): number {
  let s = a.level === "iniciante" ? (compound ? 3 : 2) : a.level === "intermediario" ? 3 : compound ? 4 : 3;
  if (a.goal === "forca" && compound) s += 1;
  return s;
}

function maxExercises(a: Answers): number {
  const byTime = a.minutes <= 45 ? 5 : a.minutes <= 60 ? 6 : 8;
  return Math.max(4, byTime - (a.level === "iniciante" ? 1 : 0));
}

// ---------- Geração ----------
// `kinds`: id do exercício -> "compound" | "isolation" (vem do banco)
export function generatePlan(a: Answers, kinds: Map<string, string>): Plan {
  const allowed = (id: string) =>
    kinds.has(id) && (a.equipment === "academia" || HOME.has(id)) && !a.limits.some((l) => AVOID[l].has(id));

  const split = chooseSplit(a);
  const focusGroups = new Set(FOCUS_GROUPS[a.focus]);
  const limit = maxExercises(a);
  const variantCount: Partial<Record<Kind, number>> = {};

  const days: PlanDay[] = split.kinds.map((kind, idx) => {
    const v = variantCount[kind] ?? 0;
    variantCount[kind] = v + 1;
    const letter = split.kinds.filter((k) => k === kind).length > 1 ? " " + "AB"[v % 2] : "";

    // Escolhe exercício para cada slot, sem repetir no mesmo dia
    const used = new Set<string>();
    let picked = TEMPLATES[kind](v).flatMap((slot, order) => {
      const pool = POOLS[slot.g].filter(allowed);
      const free = pool.filter((id) => !used.has(id));
      if (!free.length) return [];
      const id = free[(slot.alt ?? 0) % free.length];
      used.add(id);
      const prio = focusGroups.has(slot.g) ? 1 : slot.prio;
      return [{ id, g: slot.g, prio, order }];
    });

    // Corta pelo tempo disponível: tira primeiro os de menor prioridade, do fim para o começo
    while (picked.length > limit) {
      const worst = picked.reduce((w, p) => (p.prio > w.prio || (p.prio === w.prio && p.order > w.order) ? p : w));
      picked = picked.filter((p) => p !== worst);
    }

    const items: PlanItem[] = picked.map(({ id, g }) => {
      const compound = kinds.get(id) === "compound";
      let sets = baseSets(a, compound) + (focusGroups.has(g) ? 1 : 0);
      sets = Math.min(5, sets);
      const [rep_min, rep_max] = id === "prancha" ? [30, 60] : reps(a, compound);
      const notes: string[] = [];
      if (compound) notes.push(a.goal === "forca" ? "Descanso 2–3 min." : "Descanso 90 s–2 min.");
      else notes.push(a.goal === "emagrecimento" ? "Descanso 45–60 s." : "Descanso 60–90 s.");
      for (const l of a.limits) if (CAUTION[l].ids.has(id)) notes.push(CAUTION[l].note);
      if (id === "prancha") notes.push("Reps = segundos.");
      return { exercise_id: id, sets, rep_min, rep_max, notes: notes.join(" ") };
    });

    return { weekday: split.weekdays[idx], name: DAY_NAME[kind] + letter, items };
  });

  // ---------- Explicação (o "porquê" de cada escolha) ----------
  const [cMin, cMax] = reps(a, true);
  const [iMin, iMax] = reps(a, false);
  const goalText: Record<Goal, string> = {
    hipertrofia: "Hipertrofia",
    forca: "Força: séries pesadas nos exercícios principais e descanso maior",
    emagrecimento: "Emagrecimento: mantenha a carga desafiadora (preserva músculo) e descansos curtos; some 2–3 sessões de cardio ou 8–10 mil passos/dia",
    saude: "Saúde e condicionamento: volume moderado e repetições médias",
  };
  const summary = [
    split.why,
    `${goalText[a.goal]}. Repetições: ${cMin}–${cMax} nos multiarticulares e ${iMin}–${iMax} nos isolados.`,
    `Até ${limit} exercícios por treino, para caber em ~${a.minutes} min.`,
    FOCUS_TEXT[a.focus],
  ];
  if (a.level === "iniciante") summary.push("Iniciante: menos séries para aprender a técnica. Termine cada série com 2–3 reps \"sobrando\".");
  if (a.level === "avancado") summary.push("Avançado: mais séries nos multiarticulares. Leve a última série perto da falha.");
  if (a.equipment === "halteres") summary.push("Só halteres, banco e peso corporal: exercícios de polia e máquina foram trocados.");
  if (a.limits.length) summary.push(`Limitações (${a.limits.join(", ")}): exercícios de risco foram removidos e os demais têm cuidados nas observações. Se doer, pare e procure um profissional.`);
  summary.push("A progressão de carga automática do app continua valendo: bata o topo da faixa em todas as séries para subir a carga.");

  return { days, summary };
}
