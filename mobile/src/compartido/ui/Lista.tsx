import { Children, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

/** Contenedor de filas: sin cajas dentro de cajas, como pide la guía (listas, no tarjetas). */
export function Lista({ children }: { children: ReactNode }) {
  const { color, medidas } = useTema();
  return (
    <View style={[styles.lista, { borderTopColor: color.line, borderRadius: medidas.radiusCard }]}>
      {Children.toArray(children)}
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { borderTopWidth: StyleSheet.hairlineWidth },
});
