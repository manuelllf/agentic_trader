import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";
import type { AccionHoja } from "@/compartido/ui/HojaAcciones";
import { MenuFlotante } from "@/compartido/ui/MenuFlotante";

export type PropsMenuPuntos = { etiqueta: string; acciones: AccionHoja[] };

/** Botón de tres puntos con su menú. En iOS lo sustituye `MenuPuntos.ios.tsx`, que es el menú del sistema. */
export function MenuPuntos({ etiqueta, acciones }: PropsMenuPuntos) {
  const { color } = useTema();
  const [arriba, setArriba] = useState<number | null>(null);
  return (
    <View style={styles.marco}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={etiqueta}
        android_ripple={{ color: color.accentBg, radius: 22 }}
        onPress={(ev) => setArriba(ev.nativeEvent.pageY + 14)}
        style={styles.boton}
      >
        <Svg width={22} height={22} viewBox="0 0 24 24" fill={color.muted}>
          <Circle cx={5} cy={12} r={1.9} />
          <Circle cx={12} cy={12} r={1.9} />
          <Circle cx={19} cy={12} r={1.9} />
        </Svg>
      </Pressable>
      <MenuFlotante visible={arriba !== null} arriba={arriba ?? undefined} acciones={acciones} onCerrar={() => setArriba(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  marco: { width: 44, height: 44 },
  boton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
