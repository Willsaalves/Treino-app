// Consentimento para a IA: antes do primeiro uso, explica o que vai para o provedor de IA e pede autorização.
// O servidor também confere (sem consentimento ele recusa com field "ai_consent").
import { Alert } from "react-native";
import { router } from "expo-router";
import { api, ApiError, DEMO, loadConfig, type Me } from "./api";

// Guardado por sessão: se outra pessoa entrar no mesmo celular, pergunta de novo
let consent: boolean | null = null;
let consentToken = "";

export async function hasAiConsent(): Promise<boolean> {
  if (DEMO) return true;
  const { token } = await loadConfig();
  if (consent == null || consentToken !== token) {
    consent = !!(await api<Me>("/api/me")).settings.ai_consent;
    consentToken = token;
  }
  return consent;
}

export async function setAiConsent(accept: boolean) {
  const r = await api<{ ai_consent: string | null }>("/api/ai/consent", { body: { accept } });
  consent = !!r.ai_consent;
  consentToken = (await loadConfig()).token;
  return consent;
}

function ask(): Promise<boolean> {
  return new Promise((resolve) => Alert.alert(
    "Usar a inteligência artificial?",
    "Para responder, o app envia ao provedor de IA (Perplexity / Anthropic, nos EUA) só o necessário: sua pergunta ou refeição, " +
    "seus dados de treino, medidas, alimentação e sono (inclusive do app Saúde, se conectado) e, na análise de fotos, suas fotos de evolução.\n\n" +
    "Os dados não são vendidos nem usados para publicidade. Você pode retirar a autorização em Perfil → Privacidade.",
    [
      { text: "Ler a política", onPress: () => { resolve(false); router.push("/privacidade"); } },
      { text: "Agora não", style: "cancel", onPress: () => resolve(false) },
      { text: "Concordo", onPress: () => setAiConsent(true).then(resolve, () => resolve(false)) },
    ],
    { cancelable: true, onDismiss: () => resolve(false) },
  ));
}

/** Garante o consentimento e roda a ação de IA. Retorna undefined se a pessoa não autorizar. */
export async function withAi<T>(fn: () => Promise<T>): Promise<T | undefined> {
  if (!(await hasAiConsent()) && !(await ask())) return undefined;
  try {
    return await fn();
  } catch (e) {
    // Autorização retirada em outro aparelho: pergunta de novo e tenta uma vez
    if (e instanceof ApiError && e.field === "ai_consent") {
      consent = false;
      if (await ask()) return fn();
      return undefined;
    }
    throw e;
  }
}
