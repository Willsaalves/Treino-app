import { useEffect, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { mediaUrl } from "@/lib/api";
import { C, Icon } from "./ui";

/** Miniatura do exercício (posição inicial). */
export function ExerciseThumb({ images, size = 56 }: { images?: string[]; size?: number }) {
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size, borderRadius: 14, backgroundColor: "#fff", overflow: "hidden" as const };
  if (!images?.length || failed) {
    return (
      <View style={[box, { backgroundColor: C.cardAlt, alignItems: "center", justifyContent: "center" }]}>
        <Icon name="barbell-outline" size={size * 0.4} color={C.muted} />
      </View>
    );
  }
  return <Image source={{ uri: mediaUrl(images[0]) }} style={box} resizeMode="cover" onError={() => setFailed(true)} />;
}

/** Demonstração animada: alterna entre a posição inicial e a final. Toque para pausar. */
export function ExerciseDemo({ images }: { images: string[] }) {
  const [frame, setFrame] = useState(0);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (paused || images.length < 2) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % images.length), 1100);
    return () => clearInterval(t);
  }, [paused, images.length]);

  if (!images.length || failed) return null;

  return (
    <Pressable onPress={() => setPaused((p) => !p)}
      style={{ borderRadius: 20, overflow: "hidden", backgroundColor: "#fff", aspectRatio: 4 / 3 }}>
      {/* As duas imagens ficam carregadas e só a opacidade muda, para não piscar */}
      {images.map((src, i) => (
        <Image key={src} source={{ uri: mediaUrl(src) }} onError={() => setFailed(true)}
          style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", opacity: frame === i ? 1 : 0 }} resizeMode="contain" />
      ))}
      <View style={{ position: "absolute", left: 12, bottom: 12, flexDirection: "row", gap: 6 }}>
        {images.map((_, i) => (
          <View key={i} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: frame === i ? C.primary : "#0000000F" }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: frame === i ? C.onPrimary : C.muted }}>{i === 0 ? "Início" : "Fim"}</Text>
          </View>
        ))}
      </View>
      {paused && (
        <View style={{ position: "absolute", right: 12, bottom: 12 }}>
          <Icon name="pause-circle" size={26} color={C.muted} />
        </View>
      )}
    </Pressable>
  );
}
