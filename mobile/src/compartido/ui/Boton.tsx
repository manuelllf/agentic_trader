import { Pressable, StyleSheet, Text } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Props = { texto: string; onPress: () => void; deshabilitado?: boolean };

/** Botón principal. Área táctil mínima de 44 px, como pide la guía de Apple y de Google. */
export function Boton({ texto, onPress, deshabilitado = false }: Props) {
  const { color, medidas } = useTema();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: deshabilitado }}
      disabled={deshabilitado}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        { minHeight: medidas.controlHeight, borderRadius: medidas.controlRadius, backgroundColor: color.btn, opacity: deshabilitado ? 0.4 : pressed ? 0.85 : 1 },
      ]}
    >
      <Text style={[styles.texto, { color: color.btnInk, fontSize: medidas.controlFont }]}>{texto}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  texto: { fontWeight: "600" },
});
