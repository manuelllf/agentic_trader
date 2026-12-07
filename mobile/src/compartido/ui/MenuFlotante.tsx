import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import type { AccionHoja } from "@/compartido/ui/HojaAcciones";

type Props = {
  visible: boolean;
  acciones: AccionHoja[];
  onCerrar: () => void;
  /** Altura (pageY) bajo la que se abre; por defecto, bajo la cabecera. Sirve para el menú de una fila. */
  arriba?: number;
};

const ANDROID = Platform.OS === "android";
const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();
const DEBAJO_CABECERA = 8 + 44 + 6;

/**
 * Menú desplegable anclado bajo la cabecera, a la derecha.
 * iOS: GlassView nativo (sin overflow:hidden ni borde artificial). Android: superficie tonal M3.
 */
export function MenuFlotante({ visible, acciones, onCerrar, arriba }: Props) {
  const t = useTranslations();
  const { color, esquema } = useTema();
  const zona = useSafeAreaInsets();
  if (!visible) return null;
  const pulsada = esquema === "oscuro" ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.06)";
  const top = arriba ?? zona.top + DEBAJO_CABECERA;

  const items = acciones.map((a) => (
    <Pressable
      key={a.texto}
      accessibilityRole="menuitem"
      onPress={() => { onCerrar(); setTimeout(a.onPress, 0); }}
      style={({ pressed }) => [
        styles.item,
        ANDROID
          ? { minHeight: 48, paddingLeft: 14, paddingRight: 16, backgroundColor: pressed ? color.raised : "transparent" }
          : { minHeight: 46, paddingHorizontal: 12, borderRadius: 14, backgroundColor: pressed ? pulsada : "transparent" },
      ]}
    >
      {a.icono ? <View style={styles.icono}>{a.icono(a.destructiva ? color.bad : color.muted)}</View> : null}
      <Text style={{ color: a.destructiva ? color.bad : color.ink, fontSize: 16, fontWeight: "600", flexShrink: 1 }}>{a.texto}</Text>
    </Pressable>
  ));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCerrar}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("app_mias_menu_cancelar")} onPress={onCerrar} style={StyleSheet.absoluteFill}>
        {VIDRIO ? (
          <GlassView style={[styles.menu, styles.menuIos, { top }]} glassEffectStyle="regular">
            {items}
          </GlassView>
        ) : (
          <View
            style={[
              styles.menu,
              { top },
              ANDROID
                ? { right: 16, minWidth: 200, backgroundColor: color.surface2, borderRadius: 20, paddingVertical: 8, elevation: 6 }
                : [styles.menuIos, { backgroundColor: esquema === "oscuro" ? "rgba(24,28,30,0.96)" : "rgba(252,253,251,0.96)" }],
            ]}
          >
            {items}
          </View>
        )}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  menu: { position: "absolute" },
  menuIos: { right: 16, width: 240, padding: 8, borderRadius: 24 },
  item: { flexDirection: "row", alignItems: "center", gap: 12 },
  icono: { width: 20, alignItems: "center" },
});
