import { useCallback, useState } from "react";
import { Alert, Linking, Pressable, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { api, type ExerciseDetail } from "@/lib/api";
import { LineChart } from "@/components/LineChart";
import { ExerciseDemo, ExerciseThumb } from "@/components/ExerciseMedia";
import { ExerciseVideo } from "@/components/ExerciseVideo";
import { Button, C, Card, Chip, Divider, ErrorBox, H1, H2, Icon, Input, Loading, P, Row, Screen } from "@/components/ui";

export default function ExerciseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [ex, setEx] = useState<ExerciseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editVideo, setEditVideo] = useState(false);
  const [videoLink, setVideoLink] = useState("");
  const [metric, setMetric] = useState<"e1rm" | "top_weight">("e1rm");

  const load = useCallback(async () => {
    try { setError(null); setEx(await api<ExerciseDetail>(`/api/exercises/${id}`)); } catch (e) { setError((e as Error).message); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (error) return <Screen><ErrorBox message={error} onRetry={load} /></Screen>;
  if (!ex) return <Screen><Loading /></Screen>;

  const hist = [...ex.history].reverse();

  const saveVideo = async (url: string) => {
    try {
      const r = await api<{ video_id: string | null }>(`/api/exercises/${ex.id}/video`, { method: "PUT", body: { url } });
      setEx({ ...ex, video_id: r.video_id, video_url: r.video_id ? `https://www.youtube.com/watch?v=${r.video_id}` : ex.video_url });
      setEditVideo(false); setVideoLink("");
    } catch (e) { Alert.alert("Não deu certo", (e as Error).message); }
  };

  return (
    <Screen>
      {ex.video_id ? <ExerciseVideo videoId={ex.video_id} /> : <ExerciseDemo images={ex.images} />}
      <Row style={{ justifyContent: "flex-end", marginTop: -4 }}>
        <Button title="Abrir no YouTube" icon="logo-youtube" variant="ghost" small onPress={() => Linking.openURL(ex.video_url)} />
        <Button title="Trocar vídeo" icon="swap-horizontal" variant="ghost" small onPress={() => setEditVideo(!editVideo)} />
      </Row>
      {editVideo && (
        <Card>
          <P muted style={{ fontSize: 14 }}>Cole o link de um vídeo do YouTube. A troca vale para todos que usam este servidor.</P>
          <Input value={videoLink} onChangeText={setVideoLink} placeholder="https://youtu.be/…" autoCapitalize="none" autoCorrect={false} />
          <Row>
            <Button title="Salvar" small onPress={() => saveVideo(videoLink)} disabled={!videoLink.trim()} />
            <Button title="Voltar ao vídeo padrão" variant="secondary" small onPress={() => saveVideo("")} />
          </Row>
        </Card>
      )}

      <View style={{ gap: 10 }}>
        <H1>{ex.name}</H1>
        <Row style={{ flexWrap: "wrap" }}>
          <Chip label={ex.muscle} />
          <Chip label={ex.equipment} />
          <Chip label={ex.kind === "compound" ? "Multiarticular" : "Isolado"} />
        </Row>
      </View>

      <Card>
        <Row><Icon name="list-outline" size={18} /><H2>Como fazer</H2></Row>
        <P>{ex.execution}</P>
      </Card>
      <Card>
        <Row><Icon name="warning-outline" size={18} color={C.yellow} /><H2>Erros comuns</H2></Row>
        <P>{ex.mistakes}</P>
      </Card>

      {ex.substitutesInfo.length > 0 && (
        <Card style={{ gap: 0 }}>
          <H2>Substitutos</H2>
          <P muted style={{ fontSize: 14, marginBottom: 6 }}>Aparelho ocupado? Estes trabalham o mesmo músculo.</P>
          {ex.substitutesInfo.map((s, i) => (
            <View key={s.id}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => router.push(`/exercise/${s.id}`)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                <Row style={{ gap: 12, paddingVertical: 10 }}>
                  <ExerciseThumb images={s.images} size={44} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.text, fontSize: 15, fontWeight: "500" }}>{s.name}</Text>
                    <Text style={{ color: C.muted, fontSize: 13 }}>{s.equipment}</Text>
                  </View>
                  <Icon name="chevron-forward" size={18} color={C.muted} />
                </Row>
              </Pressable>
            </View>
          ))}
        </Card>
      )}

      <Card>
        <H2>Sua evolução</H2>
        {hist.length === 0 ? <P muted>Registre séries deste exercício para ver sua evolução aqui.</P> : (
          <>
            <Row>
              <Chip label="Força (1RM)" active={metric === "e1rm"} onPress={() => setMetric("e1rm")} />
              <Chip label="Carga máxima" active={metric === "top_weight"} onPress={() => setMetric("top_weight")} />
            </Row>
            <P muted style={{ fontSize: 13 }}>
              {metric === "e1rm" ? "Quanto você levantaria 1 vez, estimado pela melhor série de cada treino." : "Maior carga usada em cada treino."}
              {"  "}Recorde: {Math.max(...hist.map((h) => h.top_weight))} kg · 1RM {Math.max(...hist.map((h) => h.e1rm))} kg
            </P>
            <LineChart unit="kg" points={hist.map((h) => ({ label: h.date.slice(5).split("-").reverse().join("/"), value: h[metric] }))} />
            {ex.history.slice(0, 6).map((h) => (
              <Row key={h.date} style={{ justifyContent: "space-between" }}>
                <Text style={{ color: C.muted }}>{h.date.split("-").reverse().join("/")}</Text>
                <Text style={{ color: C.text }}>{h.top_weight} kg · {h.best_reps} reps · {h.sets} séries</Text>
              </Row>
            ))}
          </>
        )}
      </Card>
    </Screen>
  );
}
