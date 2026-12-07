import type { ReactNode } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";

type Props = { visible: boolean; titulo: string; accion?: string; onCerrar: () => void; children: ReactNode };

const ANDROID = Platform.OS === "android";
const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();

/** Hoja inferior flotante: panel Liquid Glass en iOS 26+ y hoja tonal M3 de 28 dp en Android. */
export function Hoja({ visible, titulo, accion, onCerrar, children }: Props) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const zona = useSafeAreaInsets();
  if (!visible) return null;

  const cuerpo = (
    <>
      <View style={[styles.asa, { backgroundColor: color.line2 }]} />
      <View style={styles.cabecera}>
        <Text accessibilityRole="header" style={{ color: color.ink, fontSize: 17, fontWeight: "700", flex: 1 }}>{titulo}</Text>
        <Pressable accessibilityRole="button" onPress={onCerrar} hitSlop={8}>
          <Text style={{ color: color.accent, fontSize: 17, fontWeight: "600" }}>{accion ?? t("builder_listo")}</Text>
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.contenido}>{children}</ScrollView>
    </>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCerrar}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("builder_cancelar")} onPress={onCerrar} style={[styles.velo, ANDROID && styles.veloAndroid]}>
        {VIDRIO ? (
          <GlassView style={[styles.hoja, styles.hojaGlass, { paddingBottom: zona.bottom + 12 }]} glassEffectStyle="regular">
            <Pressable onPress={() => {}} style={styles.relleno}>{cuerpo}</Pressable>
          </GlassView>
        ) : (
          <Pressable
            onPress={() => {}}
            style={[
              styles.hoja,
              { backgroundColor: color.raised, paddingBottom: zona.bottom + 12 },
              ANDROID ? styles.hojaAndroid : { borderRadius: medidas.radiusCard },
            ]}
          >
            {cuerpo}
          </Pressable>
        )}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  velo: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.35)", padding: 12 },
  veloAndroid: { padding: 0 },
  hoja: { maxHeight: "88%", paddingHorizontal: 16, paddingTop: 10, gap: 8 },
  hojaGlass: { borderRadius: 28 },
  hojaAndroid: { maxHeight: "92%", borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  relleno: { gap: 8, maxHeight: "100%" },
  asa: { alignSelf: "center", width: 36, height: 4, borderRadius: 2, opacity: 0.6 },
  cabecera: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  contenido: { gap: 14, paddingBottom: 8 },
});
