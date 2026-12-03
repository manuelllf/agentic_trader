import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Props = { titulo: string; accion?: ReactNode };

/** Título de una pantalla con una acción opcional a la derecha. */
export function Cabecera({ titulo, accion }: Props) {
  const { color, medidas } = useTema();
  return (
    <View style={styles.caja}>
      <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink, fontSize: medidas.controlFont + 11 }]}>{titulo}</Text>
      {accion}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12, minHeight: 44 },
  titulo: { fontWeight: "700", flexShrink: 1 },
});
