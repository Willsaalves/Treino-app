import { log } from "./logger.js";
// Estimativa de calorias e macros a partir de uma descrição ou foto da refeição (IA).
import { askAI, type Part } from "./ai.js";

const SYSTEM = `Você é um nutricionista que estima calorias e macronutrientes de refeições, para um app brasileiro de treino.
Recebe uma descrição em texto e/ou uma foto do prato.

Regras:
- Identifique cada alimento e estime a quantidade (em g, ml ou unidades) usando porções brasileiras comuns quando não for dita.
- Use valores de referência da tabela TACO/TBCA quando possível. Considere óleo/manteiga de preparo quando fizer sentido.
- Se a pessoa disser a quantidade, use exatamente a quantidade dita.
- Na foto, estime pelo tamanho do prato e dos talheres. Seja realista, não otimista.
- Se não for comida ou não der para identificar, devolva "items": [] e explique em "notes".
- Se a pessoa descrever várias refeições, liste todos os itens de todas elas.
- Seja breve: "amount" só com a quantidade (ex.: "2 unidades", "150 g") e "notes" com no máximo 2 frases.

Responda SOMENTE com JSON válido, sem texto antes ou depois, neste formato:
{"items":[{"name":"Arroz branco cozido","amount":"150 g","kcal":190,"protein_g":4,"carbs_g":42,"fat_g":0}],"notes":"observação curta em português, opcional"}`;

export type FoodItem = { name: string; amount: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number };
export type FoodEstimate = { items: FoodItem[]; totals: Omit<FoodItem, "name" | "amount">; notes: string };

const n = (v: unknown) => {
  const x = Math.round(Number(String(v ?? 0).replace(",", ".")));
  return Number.isFinite(x) && x >= 0 && x < 10000 ? x : 0;
};

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["items", "notes"],
  properties: {
    items: { type: "array", items: {
      type: "object", additionalProperties: false, required: ["name", "amount", "kcal", "protein_g", "carbs_g", "fat_g"],
      properties: {
        name: { type: "string" }, amount: { type: "string" },
        kcal: { type: "number" }, protein_g: { type: "number" }, carbs_g: { type: "number" }, fat_g: { type: "number" },
      },
    } },
    notes: { type: "string" },
  },
};

/** Lê o JSON da resposta, tolerando ```json, texto em volta, vírgula decimal ("12,5") e vírgula sobrando no fim. */
export function parseLooseJson(text: string): any {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  if (start < 0) return null;
  // acha o fim do primeiro objeto contando chaves (ignorando as que estão dentro de textos)
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) { end = i; break; }
  }
  if (end < 0) return null; // resposta cortada no meio
  const body = cleaned.slice(start, end + 1);
  for (const candidate of [body, body.replace(/(:\s*-?\d+),(\d+)/g, "$1.$2").replace(/,\s*([}\]])/g, "$1")]) {
    try { return JSON.parse(candidate); } catch { /* tenta a próxima correção */ }
  }
  return null;
}

export function sumFoods(items: Omit<FoodItem, "name" | "amount">[]) {
  return items.reduce((t, i) => ({
    kcal: t.kcal + i.kcal, protein_g: t.protein_g + i.protein_g, carbs_g: t.carbs_g + i.carbs_g, fat_g: t.fat_g + i.fat_g,
  }), { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
}

export async function estimateFood(text: string, image?: { mime: string; data: string }, userId?: number): Promise<FoodEstimate> {
  const content: Part[] = [];
  if (image) content.push({ type: "image", mime: image.mime, data: image.data });
  content.push({ type: "text", text: text.trim()
    ? `O que eu comi: ${text.trim()}`
    : "Estime a refeição da foto." });

  const ask = (extra?: string) => askAI({
    system: SYSTEM,
    turns: [{ role: "user", content: extra ? [...content, { type: "text", text: extra }] : content }],
    maxTokens: 4000,
    reasoning: "minimal",
    json: { name: "estimativa_refeicao", schema: SCHEMA },
    usage: userId ? { userId, feature: "comida" } : undefined,
  });
  let raw = await ask();
  let parsed = parseLooseJson(raw);
  if (!parsed) {
    log.warn("[comida] resposta da IA não era JSON, tentando de novo:\n" + raw.slice(0, 2000));
    raw = await ask("Sua resposta anterior veio cortada ou não era JSON válido. Responda SOMENTE com o JSON, com 'amount' e 'notes' bem curtos.");
    parsed = parseLooseJson(raw);
  }
  if (!parsed) {
    log.warn("[comida] a segunda resposta também não era JSON:\n" + raw.slice(0, 2000));
    throw new Error("A IA não devolveu um resultado legível. Tente registrar uma refeição por vez.");
  }
  const items: FoodItem[] = (Array.isArray(parsed.items) ? parsed.items : []).slice(0, 30).map((i: any) => ({
    name: String(i?.name ?? "Item").slice(0, 80),
    amount: String(i?.amount ?? "").slice(0, 40),
    kcal: n(i?.kcal), protein_g: n(i?.protein_g), carbs_g: n(i?.carbs_g), fat_g: n(i?.fat_g),
  }));
  return { items, totals: sumFoods(items), notes: typeof parsed.notes === "string" ? parsed.notes.slice(0, 300) : "" };
}
