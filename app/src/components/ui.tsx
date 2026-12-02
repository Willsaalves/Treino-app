import { type ComponentProps, type ReactNode, useState } from "react";
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";

// Tema claro e minimalista. Trocar as cores aqui muda o app inteiro.
export const C = {
  bg: "#F6F6F8",
  card: "#FFFFFF",
  cardAlt: "#F0F0F3",
  border: "#E6E6EB",
  text: "#121216",
  muted: "#8A8A96",
  primary: "#121216",       // botões principais
  onPrimary: "#FFFFFF",
  accent: "#FF5A36",        // destaques e progresso
  accentSoft: "#FF5A3614",
  green: "#17B26A",
  greenSoft: "#17B26A14",
  yellow: "#E59A0B",
  yellowSoft: "#E59A0B1F",
  blue: "#2F6BFF",
  danger: "#E5484D",
};

export type IconName = ComponentProps<typeof Ionicons>["name"];
export function Icon({ name, size = 20, color = C.text }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

export function Screen({ children, refreshing, onRefresh }: { children: ReactNode; refreshing?: boolean; onRefresh?: () => void }) {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 20, paddingBottom: 56, gap: 14 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.muted} /> : undefined}
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function H1({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.h1, style]}>{children}</Text>;
}
export function H2({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.h2, style]}>{children}</Text>;
}
export function P({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.p, muted && { color: C.muted }, style]}>{children}</Text>;
}
export function Label({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.label, style]}>{children}</Text>;
}

type Variant = "primary" | "secondary" | "ghost" | "success" | "danger";
const BTN: Record<Variant, { bg: string; fg: string }> = {
  primary: { bg: C.primary, fg: C.onPrimary },
  secondary: { bg: C.cardAlt, fg: C.text },
  ghost: { bg: "transparent", fg: C.text },
  success: { bg: C.green, fg: "#fff" },
  danger: { bg: "#FDECEC", fg: C.danger },
};

export function Button({ title, onPress, variant = "primary", disabled, small, icon, style }: {
  title: string; onPress: () => void; variant?: Variant; disabled?: boolean; small?: boolean; icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const { bg, fg } = BTN[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [s.btn, small && s.btnSmall, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }, style]}
    >
      {icon ? <Icon name={icon} size={small ? 16 : 18} color={fg} /> : null}
      <Text style={[s.btnText, { color: fg }, small && { fontSize: 14 }]}>{title}</Text>
    </Pressable>
  );
}

export function IconButton({ name, onPress, color = C.text, size = 22, style }: {
  name: IconName; onPress: () => void; color?: string; size?: number; style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable onPress={onPress} hitSlop={10} style={({ pressed }) => [{ padding: 6, opacity: pressed ? 0.5 : 1 }, style]}>
      <Icon name={name} size={size} color={color} />
    </Pressable>
  );
}

export function Input(props: TextInputProps & { label?: string; error?: string | null }) {
  const { label, error, style, secureTextEntry, ...rest } = props;
  // Campos de senha ganham o botão de olho para mostrar o que foi digitado
  const [show, setShow] = useState(false);
  const isPassword = !!secureTextEntry;
  return (
    <View style={{ gap: 6, flexShrink: 1 }}>
      {label ? <Label>{label}</Label> : null}
      <View style={{ justifyContent: "center" }}>
        <TextInput placeholderTextColor={C.muted} style={[s.input, error ? { borderColor: C.danger } : null, isPassword ? { paddingRight: 48 } : null, style]}
          secureTextEntry={isPassword && !show} {...(isPassword ? { autoCapitalize: "none" as const, autoCorrect: false } : null)} {...rest} />
        {isPassword ? (
          <Pressable onPress={() => setShow(!show)} hitSlop={10} accessibilityLabel={show ? "Esconder senha" : "Mostrar senha"}
            style={{ position: "absolute", right: 14 }}>
            <Icon name={show ? "eye-off-outline" : "eye-outline"} size={20} color={C.muted} />
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={{ color: C.danger, fontSize: 13 }}>{error}</Text> : null}
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && { backgroundColor: C.primary, borderColor: C.primary }]}>
      <Text style={{ color: active ? C.onPrimary : C.text, fontSize: 14, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

/** Opção grande e tocável, usada no cadastro e no questionário. */
export function Option({ title, subtitle, icon, selected, onPress, multi }: {
  title: string; subtitle?: string; icon?: IconName; selected?: boolean; onPress: () => void; multi?: boolean;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.option, selected && s.optionOn, pressed && { opacity: 0.8 }]}>
      {icon ? (
        <View style={[s.optionIcon, selected && { backgroundColor: C.primary }]}>
          <Icon name={icon} size={20} color={selected ? C.onPrimary : C.text} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: C.text, fontSize: 16, fontWeight: "600" }}>{title}</Text>
        {subtitle ? <Text style={{ color: C.muted, fontSize: 13 }}>{subtitle}</Text> : null}
      </View>
      <Icon
        name={selected ? (multi ? "checkbox" : "checkmark-circle") : multi ? "square-outline" : "ellipse-outline"}
        size={22} color={selected ? C.primary : C.border}
      />
    </Pressable>
  );
}

/** Linha de lista tocável com ícone e seta. */
export function ListRow({ title, subtitle, icon, onPress, right, danger }: {
  title: string; subtitle?: string; icon?: IconName; onPress?: () => void; right?: ReactNode; danger?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.row, pressed && { opacity: 0.6 }]}>
      {icon ? <Icon name={icon} size={20} color={danger ? C.danger : C.text} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: danger ? C.danger : C.text, fontSize: 16 }}>{title}</Text>
        {subtitle ? <Text style={{ color: C.muted, fontSize: 13 }}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-forward" size={18} color={C.muted} /> : null)}
    </Pressable>
  );
}

export function Bar({ value, goal, color = C.accent }: { value: number; goal: number; color?: string }) {
  const pct = Math.max(0, Math.min(1, goal ? value / goal : 0));
  return (
    <View style={s.barBg}>
      <View style={[s.barFill, { width: `${pct * 100}%`, backgroundColor: pct >= 1 ? C.green : color }]} />
    </View>
  );
}

export function Loading() {
  return <View style={{ padding: 40 }}><ActivityIndicator color={C.muted} /></View>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card style={{ alignItems: "center", paddingVertical: 24 }}>
      <Icon name="cloud-offline-outline" size={28} color={C.muted} />
      <P muted style={{ textAlign: "center" }}>{message}</P>
      {onRetry ? <Button title="Tentar de novo" variant="secondary" small onPress={onRetry} /> : null}
      {/^(Sem conexão|Servidor não respondeu)/.test(message) ? (
        <Button title="Trocar servidor" variant="ghost" small icon="swap-horizontal-outline" onPress={() => router.push("/servidor")} />
      ) : null}
    </Card>
  );
}

export function Empty({ icon, title, text, action }: { icon: IconName; title: string; text?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: "center", gap: 8, paddingVertical: 32, paddingHorizontal: 16 }}>
      <View style={s.emptyIcon}><Icon name={icon} size={26} color={C.muted} /></View>
      <H2 style={{ textAlign: "center" }}>{title}</H2>
      {text ? <P muted style={{ textAlign: "center" }}>{text}</P> : null}
      {action}
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", gap: 8 }, style]}>{children}</View>;
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: C.border }} />;
}

/** Seletor de data com setas (usado em Treino e Dieta). */
export function DateNav({ label, onPrev, onNext }: { label: string; onPrev: () => void; onNext: () => void }) {
  return (
    <Row style={{ justifyContent: "space-between" }}>
      <IconButton name="chevron-back" onPress={onPrev} color={C.muted} />
      <Text style={{ color: C.text, fontWeight: "600", fontSize: 15 }}>{label}</Text>
      <IconButton name="chevron-forward" onPress={onNext} color={C.muted} />
    </Row>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 20, padding: 18, gap: 10 },
  h1: { color: C.text, fontSize: 28, fontWeight: "800", letterSpacing: -0.5 },
  h2: { color: C.text, fontSize: 17, fontWeight: "700" },
  p: { color: C.text, fontSize: 15, lineHeight: 22 },
  label: { color: C.muted, fontSize: 12, fontWeight: "600", letterSpacing: 0.4, textTransform: "uppercase" },
  btn: { flexDirection: "row", gap: 8, paddingVertical: 15, paddingHorizontal: 20, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  btnSmall: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: 11 },
  btnText: { fontWeight: "700", fontSize: 16 },
  input: { backgroundColor: C.card, color: C.text, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16, borderWidth: 1, borderColor: C.border },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  option: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: C.card, borderRadius: 16, padding: 16, borderWidth: 1.5, borderColor: C.card },
  optionOn: { borderColor: C.primary },
  optionIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: C.cardAlt, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14 },
  barBg: { height: 6, borderRadius: 3, backgroundColor: C.cardAlt, overflow: "hidden" },
  barFill: { height: 6, borderRadius: 3 },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.cardAlt, alignItems: "center", justifyContent: "center", marginBottom: 4 },
});
