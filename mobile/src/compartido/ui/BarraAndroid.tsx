import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";

/** Altura de la cápsula flotante de Android (maqueta: 68 px, la misma geometría que la de iOS). */
export const ALTURA_BARRA_ANDROID = 68 + 10;

type Ruta = { key: string; name: string };
type Opciones = { title?: string; tabBarIcon?: (props: { focused: boolean; color: string; size: number }) => ReactNode };

type Props = {
  state: { index: number; routes: Ruta[] };
  descriptors: Record<string, { options: Opciones }>;
  navigateToTab: (clave: string) => void;
};

/**
 * Barra de pestañas de Android (maqueta): cápsula flotante de 68 sobre el contenido, superficie tonal `nav`
 * con elevación M3 y la pestaña activa en una pastilla tonal que ocupa su celda. El contenedor no ocupa espacio.
 */
export function BarraAndroid({ state, descriptors, navigateToTab }: Props) {
  const { color } = useTema();
  const zona = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={styles.contenedor}>
      <View style={[styles.capsula, { backgroundColor: color.nav, bottom: Math.max(10, zona.bottom - 10) }]}>
        {state.routes.map((ruta, i) => {
          const activa = state.index === i;
          const opciones = descriptors[ruta.key]?.options ?? {};
          const tinta = activa ? color.ink : color.muted;
          return (
            <Pressable
              key={ruta.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: activa }}
              accessibilityLabel={opciones.title}
              onPress={() => { if (!activa) navigateToTab(ruta.key); }}
              style={[styles.pestana, activa && { backgroundColor: color.pill }]}
            >
              {opciones.tabBarIcon?.({ focused: activa, color: tinta, size: 24 })}
              <Text numberOfLines={1} style={[styles.etiqueta, { color: tinta, fontWeight: activa ? "600" : "500" }]}>
                {opciones.title}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  contenedor: { height: 0 },
  capsula: {
    position: "absolute",
    left: 14,
    right: 14,
    height: 68,
    borderRadius: 34,
    flexDirection: "row",
    alignItems: "stretch",
    padding: 6,
    gap: 2,
    elevation: 4,
    shadowColor: "#000",
    shadowOpacity: 0.28,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  pestana: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, borderRadius: 28 },
  etiqueta: { fontSize: 12 },
});

/** Iconos Material de las pestañas, dibujados en trazo como el resto de la app. */
export function IconoPestana({ nombre, color, size = 24 }: { nombre: "liga" | "privadas" | "crear" | "mias" | "cuenta"; color: string; size?: number }) {
  const trazo = { stroke: color, strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {nombre === "liga" && (
        <>
          <Path d="M5 20v-7" {...trazo} />
          <Path d="M12 20V6" {...trazo} />
          <Path d="M19 20v-10" {...trazo} />
        </>
      )}
      {nombre === "privadas" && (
        <>
          <Circle cx={9} cy={8} r={3.4} {...trazo} />
          <Path d="M3 19.5c0-3.2 2.7-5.3 6-5.3s6 2.1 6 5.3" {...trazo} />
          <Path d="M15.5 4.8a3.2 3.2 0 0 1 0 6.2" {...trazo} />
          <Path d="M17.5 14.5c2 .6 3.5 2.4 3.5 5" {...trazo} />
        </>
      )}
      {nombre === "crear" && (
        <>
          <Circle cx={12} cy={12} r={9} {...trazo} />
          <Path d="M12 8v8M8 12h8" {...trazo} />
        </>
      )}
      {nombre === "mias" && (
        <>
          <Path d="M12 4 3 9l9 5 9-5-9-5Z" {...trazo} />
          <Path d="m3 14 9 5 9-5" {...trazo} />
        </>
      )}
      {nombre === "cuenta" && (
        <>
          <Circle cx={12} cy={12} r={9} {...trazo} />
          <Circle cx={12} cy={10} r={3} {...trazo} />
          <Path d="M6.5 18.2c1-2.4 3-3.7 5.5-3.7s4.5 1.3 5.5 3.7" {...trazo} />
        </>
      )}
    </Svg>
  );
}
