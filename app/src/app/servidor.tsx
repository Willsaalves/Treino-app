import { useEffect, useState } from "react";
import { router } from "expo-router";
import { api, loadConfig, normalizeUrl, saveConfig, suggestedUrl } from "@/lib/api";
import { Button, C, Card, H1, Icon, Input, P, Row, Screen } from "@/components/ui";

export default function ServerScreen() {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const suggestion = suggestedUrl();
  useEffect(() => { loadConfig().then((c) => setUrl(c.url || suggestion)); }, [suggestion]);

  const connect = async () => {
    setBusy(true); setStatus(null);
    const prev = await loadConfig();
    setUrl(normalizeUrl(url));
    await saveConfig({ url });
    try {
      await api("/api/health", { noFallback: true });
      setStatus({ ok: true, text: "Conectado" });
      // Logado: continua na conta (se o servidor não reconhecer a sessão, o app volta para o login sozinho)
      router.replace(prev.token ? "/" : "/login");
    } catch (e) {
      await saveConfig({ url: prev.url });
      setStatus({ ok: false, text: (e as Error).message });
    } finally { setBusy(false); }
  };

  return (
    <Screen>
      <H1>Conectar ao servidor</H1>
      <P muted>
        O app guarda seus dados num servidor no seu PC. Rode o iniciar.bat no PC e copie o endereço que aparece na tela.
      </P>
      <Card>
        <Input label="Endereço do servidor" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false}
          keyboardType="url" placeholder="http://192.168.0.10:3333" />
        {!!suggestion && normalizeUrl(url) !== suggestion && (
          <Button title={`Usar ${suggestion}`} variant="ghost" onPress={() => setUrl(suggestion)} />
        )}
        <Button title={busy ? "Conectando…" : "Conectar"} onPress={connect} disabled={busy || !url.trim()} />
        {status && (
          <Row>
            <Icon name={status.ok ? "checkmark-circle" : "alert-circle"} size={18} color={status.ok ? C.green : C.danger} />
            <P style={{ flex: 1, color: status.ok ? C.green : C.danger, fontSize: 14 }}>{status.text}</P>
          </Row>
        )}
      </Card>
    </Screen>
  );
}
