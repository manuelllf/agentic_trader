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
 * Menú desplegable (`.menu` de la maqueta: 262 pt, radio 24).
 * iOS: GlassView (SwiftUI Menu exige envolver el disparador y rompería esta API controlada por `visible`).
 * Android: superficie tonal Material 3 Expressive con ripple acotado.
 */
export function MenuFlotante({ visible, acciones, onCerrar, arriba }: Props) {
  const t = useTranslations();
  const { color, esquema } = useTema();
  const zona = useSafeAreaInsets();
  if (!visible) return null;

  const pulsada = esquema === "oscuro" ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.06)";
  const top = arriba ?? zona.top + DEBAJO_CABECERA;

  const items = acciones.map((a) => (
    <View key={a.texto} style={[styles.itemMarco, ANDROID && styles.itemMarcoAndroid]}>
      <Pressable
        accessibilityRole="menuitem"
        android_ripple={ANDROID ? { color: color.accentBg, borderless: false } : undefined}
        onPress={() => { onCerrar(); setTimeout(a.onPress, 0); }}
        style={({ pressed }) => [
          styles.item,
          ANDROID ? styles.itemAndroid : styles.itemIos,
          !ANDROID && pressed && { backgroundColor: pulsada },
        ]}
      >
        {a.icono ? <View style={styles.icono}>{a.icono(a.destructiva ? color.bad : color.muted)}</View> : null}
        <Text style={[styles.texto, { color: a.destructiva ? color.bad : color.ink }]}>{a.texto}</Text>
      </Pressable>
    </View>
  ));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCerrar}>
      <View style={StyleSheet.absoluteFill}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("app_mias_menu_cancelar")}
          onPress={onCerrar}
          style={StyleSheet.absoluteFill}
        />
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
                ? [styles.menuAndroid, { backgroundColor: color.surface2 }]
                : [styles.menuIos, { backgroundColor: esquema === "oscuro" ? "rgba(38,46,49,0.92)" : "rgba(255,255,255,0.94)" }],
            ]}
          >
            {items}
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  menu: { position: "absolute", right: 14, width: 262, padding: 6 },
  menuIos: { borderRadius: 24 },
  menuAndroid: { borderRadius: 20, elevation: 6 },
  itemMarco: { borderRadius: 18, overflow: "hidden" },
  itemMarcoAndroid: { borderRadius: 14 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14 },
  itemIos: { minHeight: 46 },
  itemAndroid: { minHeight: 48 },
  icono: { width: 20, alignItems: "center" },
  texto: { fontSize: 17, fontWeight: "500", flexShrink: 1 },
});
