import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Props = { titulo: string; subtitulo?: string; inicio?: ReactNode; final?: ReactNode; alPulsar?: () => void };

/** Fila de lista: título, subtítulo opcional y algo a la derecha. Área táctil de 44 px mínimo. */
export function Fila({ titulo, subtitulo, inicio, final, alPulsar }: Props) {
  const { color, medidas } = useTema();
  const contenido = (
    <>
      {inicio}
      <View style={styles.texto}>
        <Text style={{ color: color.ink, fontSize: medidas.controlFont, fontWeight: "600" }}>{titulo}</Text>
        {subtitulo && <Text style={{ color: color.muted, fontSize: medidas.infoSize, marginTop: 2 }}>{subtitulo}</Text>}
      </View>
      {final}
    </>
  );
  if (!alPulsar) return <View style={[styles.fila, { borderBottomColor: color.line }]}>{contenido}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={alPulsar}
      style={({ pressed }) => [styles.fila, { borderBottomColor: color.line, backgroundColor: pressed ? color.surface : "transparent" }]}
    >
      {contenido}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  texto: { flex: 1 },
});
