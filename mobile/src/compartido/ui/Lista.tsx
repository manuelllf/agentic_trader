import { Children, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Props = {
  children: ReactNode;
  /** Sangría del separador: 16 por defecto; 57 cuando las celdas llevan icono (maqueta `.cu-grupo.iconos`). */
  sangria?: number;
};

/**
 * Lista agrupada de las maquetas: una tarjeta de superficie con celdas separadas por una línea que arranca a
 * 16 px y llega al borde derecho. Esquinas de 10 en iOS y de 16 en Android (M3).
 */
export function Lista({ children, sangria = 16 }: Props) {
  const { color } = useTema();
  return (
    <View style={[styles.lista, { backgroundColor: color.surface }]}>
      {Children.toArray(children).map((hijo, indice) => (
        <View key={indice} style={styles.celda}>
          {indice > 0 && <View style={[styles.separador, { left: sangria, backgroundColor: color.line }]} />}
          {hijo}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { overflow: "hidden", borderRadius: Platform.OS === "android" ? 16 : 10 },
  celda: { paddingHorizontal: 16 },
  separador: { position: "absolute", top: 0, right: 0, height: StyleSheet.hairlineWidth, zIndex: 1 },
});
