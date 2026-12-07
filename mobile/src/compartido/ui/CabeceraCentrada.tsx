import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Props = { titulo: string; izquierda?: ReactNode; derecha?: ReactNode };

/** Cabecera de pestaña o pila: el título centrado y, a cada lado, lo que pida la pantalla (menú, volver, acciones). */
export function CabeceraCentrada({ titulo, izquierda, derecha }: Props) {
  const { color, medidas } = useTema();
  return (
    <View style={styles.caja}>
      <View style={styles.lado}>{izquierda}</View>
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        style={[styles.titulo, { color: color.ink, fontSize: medidas.controlFont + 11 }]}
      >
        {titulo}
      </Text>
      <View style={[styles.lado, styles.derecha]}>{derecha}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 52 },
  lado: { minWidth: 44, height: 44, flexDirection: "row", alignItems: "center" },
  derecha: { justifyContent: "flex-end", gap: 8 },
  titulo: { flex: 1, textAlign: "center", fontWeight: "700", paddingHorizontal: 8 },
});
