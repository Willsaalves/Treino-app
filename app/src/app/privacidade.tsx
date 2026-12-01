import { useEffect, useState } from "react";
import { Linking } from "react-native";
import { DEMO, loadConfig, suggestedUrl } from "@/lib/api";
import { Markdown } from "@/components/Markdown";
import { Button, Card, ErrorBox, Loading, Screen } from "@/components/ui";

// Mesmo texto do arquivo PRIVACIDADE.md do projeto: vem do servidor e, se ele estiver fora do ar, do GitHub
export const PRIVACY_URL = "https://github.com/Willsaalves/Treino-app/blob/main/PRIVACIDADE.md";
const RAW_URL = "https://raw.githubusercontent.com/Willsaalves/Treino-app/main/PRIVACIDADE.md";

async function fetchText(url: string) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { headers: { "ngrok-skip-browser-warning": "1" }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`Erro ${res.status}`);
    return await res.text();
  } finally { clearTimeout(t); }
}

/** Texto da política: do servidor e, se ele estiver fora do ar, do GitHub. */
async function fetchPolicy(): Promise<string> {
  const server = DEMO ? "" : (await loadConfig()).url || suggestedUrl();
  for (const url of [server && `${server}/privacidade.md`, RAW_URL].filter(Boolean) as string[]) {
    try { return await fetchText(url); } catch { /* tenta o próximo */ }
  }
  throw new Error("Não consegui carregar a política agora. Abra pelo link abaixo.");
}

export default function PrivacyScreen() {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    fetchPolicy().then((t) => { if (alive) setText(t); }, (e) => { if (alive) setError((e as Error).message); });
    return () => { alive = false; };
  }, [attempt]);

  return (
    <Screen>
      {error ? <ErrorBox message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} /> : !text ? <Loading /> : <Card><Markdown text={text} /></Card>}
      <Button title="Abrir no navegador" icon="open-outline" variant="ghost" small onPress={() => Linking.openURL(PRIVACY_URL)} />
    </Screen>
  );
}
