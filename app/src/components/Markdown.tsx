// Markdown simples para textos da IA: **negrito**, listas com "-"/"•"/"1." e títulos com "#".
import { Text, View } from "react-native";
import { C } from "@/components/ui";

function Inline({ text, style }: { text: string; style?: object }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <Text style={[{ color: C.text, fontSize: 15, lineHeight: 22 }, style]} selectable>
      {parts.map((p, i) => p.startsWith("**") && p.endsWith("**")
        ? <Text key={i} style={{ fontWeight: "700" }}>{p.slice(2, -2)}</Text>
        : p)}
    </Text>
  );
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  return (
    <View style={{ gap: 6 }}>
      {lines.map((raw, i) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <View key={i} style={{ height: 2 }} />;
        const heading = line.match(/^#{1,4}\s+(.*)$/);
        if (heading) return <Inline key={i} text={`**${heading[1].replace(/\*\*/g, "")}**`} style={{ fontSize: 16, marginTop: 4 }} />;
        const bullet = line.match(/^(\s*)(?:[-•*]|\d+\.)\s+(.*)$/);
        if (bullet) {
          const indent = Math.min(2, Math.floor(bullet[1].length / 2));
          return (
            <View key={i} style={{ flexDirection: "row", gap: 8, paddingLeft: 4 + indent * 14 }}>
              <Text style={{ color: C.accent, fontSize: 15, lineHeight: 22 }}>•</Text>
              <View style={{ flex: 1 }}><Inline text={bullet[2]} /></View>
            </View>
          );
        }
        return <Inline key={i} text={line} />;
      })}
    </View>
  );
}
