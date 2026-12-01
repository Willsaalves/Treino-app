import { log } from "./logger.js";
// Chamada de IA compartilhada (Coach e cálculo de comida).
// Claude direto (ANTHROPIC_API_KEY) ou pela Agent API da Perplexity (PERPLEXITY_API_KEY).
// Se as duas estiverem preenchidas, usa o Claude direto.
import Anthropic from "@anthropic-ai/sdk";

export type Part = { type: "text"; text: string } | { type: "image"; mime: string; data: string };
export type Turn = { role: "user" | "assistant"; content: string | Part[] };
// json: pede resposta estruturada nesse formato (a Perplexity garante o JSON; no Claude direto vale a instrução do prompt)
// reasoning: quanto o modelo "pensa" antes de responder (Perplexity). O raciocínio gasta o mesmo limite de tokens da resposta;
// se gastar tudo, a resposta volta vazia. Por isso o limite é alto e o padrão é "low".
type Effort = "minimal" | "low" | "medium" | "high";
type Request = { system: string; turns: Turn[]; maxTokens?: number; reasoning?: Effort; json?: { name: string; schema: Record<string, unknown> } };

const CLAUDE_MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
const PPLX_URL = "https://api.perplexity.ai/v1/agent";
const PPLX_MODEL = process.env.PERPLEXITY_MODEL ?? "anthropic/claude-sonnet-5-5";

export function aiProvider(): "anthropic" | "perplexity" | null {
  if (process.env.ANTHROPIC_API_KEY?.trim()) return "anthropic";
  if (process.env.PERPLEXITY_API_KEY?.trim()) return "perplexity";
  return null;
}

export const NO_AI_KEY = "Sem chave de IA. Preencha ANTHROPIC_API_KEY ou PERPLEXITY_API_KEY no arquivo server/.env e reinicie o servidor.";

export async function askAI(req: Request): Promise<string> {
  const provider = aiProvider();
  if (!provider) throw new Error(NO_AI_KEY);
  return provider === "anthropic" ? callAnthropic(req) : callPerplexity(req);
}

async function callAnthropic({ system, turns, maxTokens = 1500 }: Request): Promise<string> {
  const client = new Anthropic();
  const res = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
    system,
    messages: turns.map((t) => ({
      role: t.role,
      content: typeof t.content === "string" ? t.content : t.content.map((p): Anthropic.ContentBlockParam => p.type === "text"
        ? { type: "text", text: p.text }
        : { type: "image", source: { type: "base64", media_type: p.mime as "image/jpeg", data: p.data } }),
    })),
  });
  return res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
}

type PplxResponse = {
  status?: string;
  incomplete_details?: { reason?: string } | null;
  output_text?: string;
  output?: { type: string; content?: { type: string; text?: string; refusal?: string }[] }[];
  error?: { message?: string } | string | null;
};

async function callPerplexity({ system, turns, maxTokens = 4000, reasoning = "low", json }: Request): Promise<string> {
  // Sem "tools": responde só com os dados enviados, sem pesquisar na internet.
  const res = await fetch(PPLX_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.PERPLEXITY_API_KEY!.trim()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: PPLX_MODEL,
      instructions: system,
      max_output_tokens: maxTokens,
      reasoning: { effort: reasoning },
      ...(json ? { response_format: { type: "json_schema", json_schema: { name: json.name, schema: json.schema, strict: true } } } : {}),
      input: turns.map((t) => ({
        type: "message",
        role: t.role,
        content: typeof t.content === "string" ? t.content : t.content.map((p) => p.type === "text"
          ? { type: "input_text", text: p.text }
          : { type: "input_image", image_url: `data:${p.mime};base64,${p.data}` }),
      })),
    }),
    signal: AbortSignal.timeout(110_000),
  });
  const data = (await res.json().catch(() => ({}))) as PplxResponse;
  if (!res.ok) {
    const msg = typeof data.error === "string" ? data.error : data.error?.message;
    if (res.status === 401) throw new Error("PERPLEXITY_API_KEY inválida. Confira a chave no server/.env.");
    throw new Error(`Perplexity respondeu ${res.status}${msg ? `: ${msg}` : ""}`);
  }
  // Junta todo texto das mensagens (inclui recusas, que vêm em "refusal" em vez de "output_text")
  const parts = (data.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
  const text = (parts.map((c) => c.text ?? c.refusal ?? "").join("\n") || data.output_text || "")
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .trim();
  if (text) return text;

  // Sem texto: registra o que veio para dar para investigar, e explica o motivo quando der
  log.warn("[ia] Perplexity sem texto:", JSON.stringify({
    status: data.status, incomplete: data.incomplete_details, error: data.error,
    output: (data.output ?? []).map((o) => ({ type: o.type, parts: (o.content ?? []).map((c) => c.type) })),
  }));
  if (data.incomplete_details?.reason === "max_output_tokens")
    throw new Error("A resposta ficou longa demais e foi cortada. Tente uma pergunta mais específica.");
  if (data.incomplete_details?.reason === "content_filter")
    throw new Error("A IA não quis responder sobre esse conteúdo (pode acontecer com fotos do corpo). Tente sem enviar fotos.");
  throw new Error("A Perplexity não devolveu texto. Tente de novo.");
}
