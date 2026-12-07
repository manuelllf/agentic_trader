import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";

type Props = {
  titulo: string;
  subtitulo?: string;
  inicio?: ReactNode;
  final?: ReactNode;
  alPulsar?: () => void;
  tinta?: string;
  /** Título en seminegrita (nombres de ligas o estrategias). Por defecto, regular, como los ajustes de iOS. */
  fuerte?: boolean;
};

/** Celda de lista agrupada (maqueta `.cu-celda` / `.pv-celda`): 17 regular, 50 de alto mínimo. */
export function Fila({ titulo, subtitulo, inicio, final, alPulsar, tinta, fuerte = false }: Props) {
  const { color } = useTema();
  const contenido = (
    <>
      {inicio}
      <View style={styles.texto}>
        <Text numberOfLines={1} style={[styles.titulo, { color: tinta ?? color.ink, fontWeight: fuerte ? "600" : "400" }]}>{titulo}</Text>
        {subtitulo ? <Text numberOfLines={1} style={[styles.subtitulo, { color: color.muted }]}>{subtitulo}</Text> : null}
      </View>
      {final}
    </>
  );
  if (!alPulsar) return <View style={styles.fila}>{contenido}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={alPulsar}
      style={({ pressed }) => [styles.fila, { backgroundColor: pressed ? color.surface2 : "transparent" }]}
    >
      {contenido}
    </Pressable>
  );
}

/** Chevrón de celda (maqueta `.chev`): 8 × 14, gris al 60 %. */
export function Chevron() {
  const { color } = useTema();
  return (
    <Svg width={8} height={14} viewBox="0 0 8 14" style={{ opacity: 0.6 }}>
      <Path d="M1.5 1.5 6.5 7l-5 5.5" fill="none" stroke={color.muted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50, paddingVertical: 8 },
  texto: { flex: 1, minWidth: 0 },
  titulo: { fontSize: 17, lineHeight: 22 },
  subtitulo: { fontSize: 15, lineHeight: 20, marginTop: 1 },
});
