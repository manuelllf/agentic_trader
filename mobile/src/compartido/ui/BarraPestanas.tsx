import { type ReactElement } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path, Circle } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";

/** Lo que la barra necesita de la navegación de expo-router. */
type Props = {
  state: { index: number; routes: { key: string; name: string }[] };
  navigateToTab: (clave: string) => void;
};

// Iconos de trazo propios (sin librerías). El grosor sube en la pestaña activa, como en la maqueta.
const ICONOS: Record<string, (color: string, grosor: number) => ReactElement> = {
  "liga/index": (c, g) => (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path d="M5 20V12M12 20V5M19 20v-7" stroke={c} strokeWidth={g} strokeLinecap="round" fill="none" />
    </Svg>
  ),
  "privadas/index": (c, g) => (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Circle cx={9} cy={8} r={3.2} stroke={c} strokeWidth={g} fill="none" />
      <Path d="M3.5 19c.8-3 3-4.6 5.5-4.6s4.7 1.6 5.5 4.6M16 11.2a2.8 2.8 0 1 0-.9-5.4M17.6 14.6c1.6.6 2.6 2 3 4.4" stroke={c} strokeWidth={g} strokeLinecap="round" fill="none" />
    </Svg>
  ),
  "crear/index": (c, g) => (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={8.5} stroke={c} strokeWidth={g} fill="none" />
      <Path d="M12 8v8M8 12h8" stroke={c} strokeWidth={g} strokeLinecap="round" />
    </Svg>
  ),
  "mias/index": (c, g) => (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path d="M12 4 3.5 8.5 12 13l8.5-4.5L12 4Zm-8.5 8 8.5 4.5 8.5-4.5M3.5 15.5 12 20l8.5-4.5" stroke={c} strokeWidth={g} strokeLinejoin="round" fill="none" />
    </Svg>
  ),
  "cuenta/index": (c, g) => (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Circle cx={12} cy={8.5} r={3.8} stroke={c} strokeWidth={g} fill="none" />
      <Path d="M4.5 20c.9-3.6 3.9-5.6 7.5-5.6s6.6 2 7.5 5.6" stroke={c} strokeWidth={g} strokeLinecap="round" fill="none" />
    </Svg>
  ),
};

const CLAVES: Record<string, string> = {
  "liga/index": "common_liga",
  "privadas/index": "common_privadas",
  "crear/index": "common_crear",
  "mias/index": "common_mias",
  "cuenta/index": "common_cuenta",
};

/** Barra flotante de las pestañas, como la de la maqueta: pastilla de acento en la pestaña activa. */
export function BarraPestanas({ state, navigateToTab }: Props) {
  const t = useTranslations();
  const { color } = useTema();
  return (
    <View style={styles.contenedor} pointerEvents="box-none">
      <View style={[styles.barra, { backgroundColor: color.surface, shadowColor: "#000" }]}>
        {state.routes.map((ruta, indice) => {
          const activa = state.index === indice;
          const tinta = activa ? color.accent : color.muted;
          const icono = ICONOS[ruta.name];
          return (
            <Pressable
              key={ruta.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: activa }}
              onPress={() => navigateToTab(ruta.key)}
              style={[styles.pestana, activa && { backgroundColor: color.accentBg }]}
            >
              {icono?.(tinta, activa ? 2.2 : 1.8)}
              <Text style={{ color: tinta, fontSize: 12, fontWeight: "600" }}>
                {t(CLAVES[ruta.name] ?? "common_liga")}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  contenedor: { position: "absolute", left: 16, right: 16, bottom: 14, alignItems: "stretch" },
  barra: {
    flexDirection: "row",
    height: 58,
    padding: 4,
    borderRadius: 999,
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  pestana: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, borderRadius: 999 },
});
