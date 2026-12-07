import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";

export type PropsHoja = {
  visible: boolean;
  titulo: string;
  accion?: string;
  onCerrar: () => void;
  /** Pie fijo abajo, fuera del scroll (p. ej. botón principal de confirmación). */
  pie?: ReactNode;
  children: ReactNode;
};

const ANDROID = Platform.OS === "android";
const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();

/** Hoja inferior (`.hoja`): hoja tonal M3 en Android; en iOS se usa `Hoja.ios.tsx` (UISheetPresentationController). */
export function Hoja({ visible, titulo, accion, onCerrar, pie, children }: PropsHoja) {
  const t = useTranslations();
  const { color, esquema } = useTema();
  const zona = useSafeAreaInsets();
  if (!visible) return null;

  const fondoVelo = esquema === "oscuro" ? "rgba(0,0,0,0.55)" : "rgba(10,20,20,0.35)";
  const pieAbajo = Math.max(16, zona.bottom + (ANDROID ? 8 : 4));

  const cuerpo = (
    <>
      <View style={[styles.asa, { backgroundColor: color.line2 }]} />
      <View style={styles.cabecera}>
        <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
          {titulo}
        </Text>
        <Pressable accessibilityRole="button" onPress={onCerrar} hitSlop={8} style={styles.botonAccion}>
          <Text style={[styles.accionTexto, { color: color.accent }]}>{accion ?? t("builder_listo")}</Text>
        </Pressable>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={[styles.contenido, !pie && { paddingBottom: pieAbajo }]}
      >
        {children}
      </ScrollView>
      {pie ? (
        <View style={[styles.pie, { borderTopColor: color.line, paddingBottom: pieAbajo }]}>{pie}</View>
      ) : null}
    </>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCerrar}>
      <KeyboardAvoidingView
        behavior={ANDROID ? "height" : "padding"}
        style={[styles.raiz, ANDROID ? styles.raizAndroid : styles.raizIos]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("builder_cancelar")}
          onPress={onCerrar}
          style={[StyleSheet.absoluteFill, { backgroundColor: fondoVelo }]}
        />
        {VIDRIO ? (
          <GlassView style={[styles.hoja, styles.hojaIos]} glassEffectStyle="regular">
            {cuerpo}
          </GlassView>
        ) : (
          <View
            style={[
              styles.hoja,
              ANDROID ? styles.hojaAndroid : styles.hojaIos,
              { backgroundColor: ANDROID ? color.surface : color.raised },
            ]}
          >
            {cuerpo}
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1, justifyContent: "flex-end" },
  raizIos: { paddingHorizontal: 8, paddingBottom: 8 },
  raizAndroid: { padding: 0 },
  hoja: { maxHeight: "86%", overflow: "hidden" },
  hojaIos: {
    borderTopLeftRadius: 38,
    borderTopRightRadius: 38,
    borderBottomLeftRadius: 46,
    borderBottomRightRadius: 46,
  },
  hojaAndroid: { maxHeight: "90%", borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  asa: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, marginTop: 8 },
  cabecera: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 8,
    minHeight: 44,
  },
  titulo: { fontSize: 19, lineHeight: 24, fontWeight: "700", flex: 1 },
  botonAccion: { minHeight: 44, justifyContent: "center", paddingLeft: 8 },
  accionTexto: { fontSize: 16, fontWeight: "600" },
  scroll: { flexGrow: 0 },
  contenido: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20, gap: 14 },
  pie: { paddingHorizontal: 20, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
});
