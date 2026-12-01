import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { router, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, ApiError, saveConfig, type User } from "@/lib/api";
import { DEFAULT_ANSWERS, isSelected, QUESTIONS, toggleAnswer, type Answers, type Plan } from "@/lib/questions";
import { PlanPreview } from "@/components/PlanPreview";
import { Bar, Button, C, ErrorBox, H1, IconButton, Input, Label, Loading, Option, P, Row } from "@/components/ui";

type Account = { name: string; email: string; password: string; invite: string };
type Body = { sex: "m" | "f" | ""; age: string; height_cm: string; weight_kg: string };

const STEP_ACCOUNT = 0, STEP_BODY = 1, FIRST_Q = 2;
const STEP_PREVIEW = FIRST_Q + QUESTIONS.length;
const num = (s: string) => Number(s.replace(",", "."));

export default function SignupScreen() {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [needInvite, setNeedInvite] = useState(false);
  const [acc, setAcc] = useState<Account>({ name: "", email: "", password: "", invite: "" });
  const [body, setBody] = useState<Body>({ sex: "", age: "", height_cm: "", weight_kg: "" });
  const [answers, setAnswers] = useState<Answers>(DEFAULT_ANSWERS);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => { api<{ invite: boolean }>("/api/health").then((h) => setNeedInvite(h.invite)).catch(() => {}); }, []);

  // Prévia do plano: busca ao chegar na etapa (o resultado só vale para a combinação step/respostas/tentativa atual)
  const previewKey = step === STEP_PREVIEW ? JSON.stringify([answers, attempt]) : null;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  if (previewKey !== loadedKey) { setLoadedKey(previewKey); setPlan(null); setFatal(null); }
  useEffect(() => {
    if (!previewKey) return;
    let alive = true;
    const [ans] = JSON.parse(previewKey) as [Answers, number];
    api<Plan>("/api/plan/preview", { body: { answers: ans } })
      .then((p) => { if (alive) setPlan(p); })
      .catch((e) => { if (alive) setFatal((e as Error).message); });
    return () => { alive = false; };
  }, [previewKey]);

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (step === STEP_ACCOUNT) {
      if (acc.name.trim().length < 2) e.name = "Informe seu nome.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(acc.email.trim())) e.email = "E-mail inválido.";
      if (acc.password.length < 6) e.password = "Use pelo menos 6 caracteres.";
      if (needInvite && !acc.invite.trim()) e.invite = "Peça o código para quem cuida do servidor.";
      if (!accepted) e.accepted_privacy = "Para continuar, aceite a política de privacidade.";
    }
    if (step === STEP_BODY) {
      if (!body.sex) e.sex = "Escolha uma opção.";
      if (!(num(body.age) >= 18 && num(body.age) <= 100)) e.age = "O app é para maiores de 18 anos.";
      if (!(num(body.height_cm) >= 120 && num(body.height_cm) <= 230)) e.height_cm = "Em cm, ex.: 175.";
      if (!(num(body.weight_kg) >= 30 && num(body.weight_kg) <= 300)) e.weight_kg = "Em kg, ex.: 72,5.";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const next = () => { if (validate()) setStep((s) => s + 1); };
  const back = () => (step === 0 ? router.back() : setStep((s) => s - 1));

  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ token: string; user: User }>("/api/auth/register", { body: {
        ...acc, email: acc.email.trim(),
        profile: { sex: body.sex, age: num(body.age), height_cm: num(body.height_cm), weight_kg: num(body.weight_kg) },
        answers, accepted_privacy: accepted,
      } });
      await saveConfig({ token: r.token }); // o layout troca para o app automaticamente
    } catch (e) {
      const field = e instanceof ApiError ? e.field : undefined;
      if (field === "profile") { setStep(STEP_BODY); setErrors({ sex: (e as Error).message }); }
      else if (field) { setStep(STEP_ACCOUNT); setErrors({ [field]: (e as Error).message }); }
      else setFatal((e as Error).message);
    } finally { setBusy(false); }
  };

  const q = step >= FIRST_Q && step < STEP_PREVIEW ? QUESTIONS[step - FIRST_Q] : null;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{
        headerLeft: () => <IconButton name="chevron-back" onPress={back} />,
        headerTitle: () => <View style={{ width: 160 }}><Bar value={step + 1} goal={STEP_PREVIEW + 1} color={C.primary} /></View>,
        headerTitleAlign: "center",
      }} />

      <ScrollView contentContainerStyle={{ padding: 24, gap: 16, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
        {step === STEP_ACCOUNT && (
          <>
            <Title title="Crie sua conta" text="Seus treinos, cargas e evolução ficam salvos nela." />
            <Input label="Nome" value={acc.name} onChangeText={(name) => setAcc({ ...acc, name })} placeholder="Como quer ser chamado"
              autoComplete="name" error={errors.name} />
            <Input label="E-mail" value={acc.email} onChangeText={(email) => setAcc({ ...acc, email })} placeholder="voce@email.com"
              autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" error={errors.email} />
            <Input label="Senha" value={acc.password} onChangeText={(password) => setAcc({ ...acc, password })} placeholder="Mínimo 6 caracteres"
              secureTextEntry autoComplete="new-password" error={errors.password} />
            {needInvite && (
              <Input label="Código de convite" value={acc.invite} onChangeText={(invite) => setAcc({ ...acc, invite })}
                autoCapitalize="none" autoCorrect={false} placeholder="Aparece na tela do servidor" error={errors.invite} />
            )}
            <Option multi selected={accepted} onPress={() => { setAccepted(!accepted); setErrors((e) => ({ ...e, accepted_privacy: "" })); }}
              title="Li e aceito a Política de Privacidade"
              subtitle="Autorizo o uso dos meus dados de saúde (peso, medidas, fotos, alimentação e sono) para o app funcionar. Tenho 18 anos ou mais." />
            <Pressable onPress={() => router.push("/privacidade")} hitSlop={8}>
              <Text style={{ color: C.accent, fontWeight: "600" }}>Ler a Política de Privacidade ›</Text>
            </Pressable>
            {errors.accepted_privacy ? <Text style={{ color: C.danger, fontSize: 13 }}>{errors.accepted_privacy}</Text> : null}
          </>
        )}

        {step === STEP_BODY && (
          <>
            <Title title="Sobre você" text="Usamos isso para calcular suas metas de calorias, proteína e água." />
            <Label>Sexo</Label>
            <Option title="Masculino" icon="male-outline" selected={body.sex === "m"} onPress={() => setBody({ ...body, sex: "m" })} />
            <Option title="Feminino" icon="female-outline" selected={body.sex === "f"} onPress={() => setBody({ ...body, sex: "f" })} />
            {errors.sex ? <P style={{ color: C.danger, fontSize: 13 }}>{errors.sex}</P> : null}
            <Row style={{ alignItems: "flex-start" }}>
              <View style={{ flex: 1 }}>
                <Input label="Idade" value={body.age} onChangeText={(age) => setBody({ ...body, age })} keyboardType="number-pad" placeholder="28" error={errors.age} />
              </View>
              <View style={{ flex: 1 }}>
                <Input label="Altura (cm)" value={body.height_cm} onChangeText={(height_cm) => setBody({ ...body, height_cm })} keyboardType="number-pad" placeholder="175" error={errors.height_cm} />
              </View>
              <View style={{ flex: 1 }}>
                <Input label="Peso (kg)" value={body.weight_kg} onChangeText={(weight_kg) => setBody({ ...body, weight_kg })} keyboardType="decimal-pad" placeholder="72,5" error={errors.weight_kg} />
              </View>
            </Row>
          </>
        )}

        {q && (
          <>
            <Title title={q.title} text={q.hint} />
            {q.options.map((o) => (
              <Option key={String(o.v)} title={o.label} subtitle={o.sub} icon={o.icon} multi={q.multi}
                selected={isSelected(answers, q, o.v)} onPress={() => setAnswers(toggleAnswer(answers, q, o.v))} />
            ))}
          </>
        )}

        {step === STEP_PREVIEW && (
          <>
            <Title title="Seu treino está pronto" text="Montado a partir das suas respostas. Depois você pode ajustar qualquer dia." />
            {fatal ? <ErrorBox message={fatal} onRetry={() => setAttempt((n) => n + 1)} /> : !plan ? <Loading /> : <PlanPreview plan={plan} />}
          </>
        )}
      </ScrollView>

      <View style={{ paddingHorizontal: 24, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 16), backgroundColor: C.bg }}>
        {step < STEP_PREVIEW
          ? <Button title={q?.multi && answers.limits.length === 0 ? "Não tenho, continuar" : "Continuar"} onPress={next} />
          : <Button title={busy ? "Criando conta…" : "Criar conta e começar"} onPress={submit} disabled={busy || !plan} />}
      </View>
    </KeyboardAvoidingView>
  );
}

function Title({ title, text }: { title: string; text?: string }) {
  return (
    <View style={{ gap: 6, marginBottom: 8 }}>
      <H1>{title}</H1>
      {text ? <P muted>{text}</P> : null}
    </View>
  );
}
