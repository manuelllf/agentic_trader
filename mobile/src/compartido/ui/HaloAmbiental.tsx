import { useId } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";

type Props = {
  /** Color base del halo (p. ej. el color del escudo en la Ficha). Por defecto, el petróleo del tema. */
  colorHex?: string;
  /** Algo más presente en la ficha de estrategia para reflejar la identidad del escudo. */
  intenso?: boolean;
};

/** Halo ambiental radial superior (maqueta-aura-v2): aporta atmósfera sin ensuciar tarjetas ni texto. */
export function HaloAmbiental({ colorHex, intenso = false }: Props) {
  const { color, esquema } = useTema();
  const id = `halo-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const tono = colorHex || color.accent;
  const opacidad = esquema === "oscuro" ? (intenso ? 0.22 : 0.16) : intenso ? 0.14 : 0.09;

  return (
    <View pointerEvents="none" style={styles.caja}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="0%" rx="68%" ry="82%">
            <Stop offset="0%" stopColor={tono} stopOpacity={opacidad} />
            <Stop offset="70%" stopColor={tono} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={100} height={100} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { position: "absolute", top: 0, left: 0, right: 0, height: 240, zIndex: 0 },
});
