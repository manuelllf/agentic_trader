import { useId } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";

type Props = {
  /** Color base del halo (p. ej. el color del escudo en Ficha o Mías). Por defecto, el petróleo del tema. */
  colorHex?: string;
  /** Algo más presente en la ficha de estrategia para reflejar la identidad del escudo. */
  intenso?: boolean;
  /** Variante de página completa (maqueta `.halo.fu`): 78 % de alto y más intenso, para Mías. */
  pagina?: boolean;
};

/** Halo ambiental radial superior (`.halo` y `.halo.fu` de la maqueta): tiñe la página sin ensuciar el texto. */
export function HaloAmbiental({ colorHex, intenso = false, pagina = false }: Props) {
  const { color, esquema } = useTema();
  const id = `halo-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const tono = colorHex || color.accent;
  const base = esquema === "oscuro" ? 0.2 : 0.13;
  const opacidad = pagina ? base * 2.1 : intenso ? base * 1.15 : base;

  return (
    <View pointerEvents="none" style={[styles.caja, pagina && styles.pagina]}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <RadialGradient
            id={id}
            cx="50%"
            cy="0%"
            rx={pagina ? "120%" : "68%"}
            ry={pagina ? "78%" : "82%"}
          >
            <Stop offset="0%" stopColor={tono} stopOpacity={opacidad} />
            <Stop offset={pagina ? "78%" : "72%"} stopColor={tono} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={100} height={100} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { position: "absolute", top: 0, left: 0, right: 0, height: 300, zIndex: 0 },
  pagina: { height: "78%" },
});
