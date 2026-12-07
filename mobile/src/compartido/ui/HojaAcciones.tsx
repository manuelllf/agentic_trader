import type { ReactNode } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";

export type AccionHoja = {
  texto: string;
  destructiva?: boolean;
  onPress: () => void;
  /** Icono a la izquierda del texto en el menú flotante (maqueta `.pv-menu button svg`). Recibe el color. */
  icono?: (color: string) => ReactNode;
};

type Props = { visible: boolean; titulo?: string; descripcion?: string; acciones: AccionHoja[]; onCerrar: () => void };

const ANDROID = Platform.OS === "android";
const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();

/** Hoja de acciones propia: panel Liquid Glass en iOS 26+ y hoja tonal M3 en Android. */
export function HojaAcciones({ visible, titulo, descripcion, acciones, onCerrar }: Props) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const zona = useSafeAreaInsets();
  if (!visible) return null;
  const ejecutar = (fn: () => void) => {
    onCerrar();
    setTimeout(fn, 0);
  };

  const cuerpo = (
    <>
      <View style={[styles.asa, { backgroundColor: color.line2 }]} />
      {titulo ? <Text style={[styles.titulo, { color: color.muted }]}>{titulo}</Text> : null}
      {descripcion ? <Text style={[styles.descripcion, { color: color.ink2 }]}>{descripcion}</Text> : null}
      <View style={{ gap: 2 }}>
        {acciones.map((a) => (
          <Pressable
            key={a.texto}
            accessibilityRole="button"
            onPress={() => ejecutar(a.onPress)}
            style={({ pressed }) => [styles.accion, { backgroundColor: pressed ? color.surface : "transparent", borderRadius: 12 }]}
          >
            <Text style={{ color: a.destructiva ? color.bad : color.ink, fontSize: 17, fontWeight: "500" }}>{a.texto}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable accessibilityRole="button" onPress={onCerrar} style={[styles.accion, styles.cancelar, { backgroundColor: VIDRIO ? "rgba(127,127,127,0.18)" : color.surface, borderRadius: medidas.controlRadius }]}>
        <Text style={{ color: color.ink, fontSize: 17, fontWeight: "600" }}>{t("app_mias_menu_cancelar")}</Text>
      </Pressable>
    </>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCerrar}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("app_mias_menu_cancelar")} onPress={onCerrar} style={[styles.velo, ANDROID && styles.veloAndroid]}>
        {VIDRIO ? (
          <GlassView style={[styles.hoja, styles.hojaGlass, { paddingBottom: zona.bottom + 12 }]} glassEffectStyle="regular">
            <Pressable onPress={() => {}} style={{ gap: 8 }}>{cuerpo}</Pressable>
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
  hoja: { paddingHorizontal: 12, paddingTop: 10, gap: 8 },
  hojaGlass: { borderRadius: 28 },
  hojaAndroid: { borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  asa: { alignSelf: "center", width: 36, height: 4, borderRadius: 2, opacity: 0.6 },
  titulo: { fontSize: 13, textAlign: "center", paddingVertical: 6 },
  descripcion: { fontSize: 15, lineHeight: 21, textAlign: "center", paddingHorizontal: 12, paddingBottom: 6 },
  accion: { minHeight: 52, justifyContent: "center", alignItems: "center", paddingHorizontal: 12 },
  cancelar: { marginTop: 4 },
});
