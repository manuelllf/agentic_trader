import { Platform, Pressable, StyleSheet, Text } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Props = {
  texto: string;
  onPress: () => void;
  deshabilitado?: boolean;
  /** Botón en pastilla (maqueta `.cr-boton`, esquinas de 24), para la cápsula de Crear. */
  pastilla?: boolean;
  /** Botón secundario de las maquetas: superficie como una celda, texto en acento (o en rojo si es `peligro`). */
  secundario?: boolean;
  /** Con `secundario`, la acción destructiva en rojo (salir, borrar). */
  peligro?: boolean;
};

/** Botón principal. Área táctil mínima de 44 px, como pide la guía de Apple y de Google. */
export function Boton({ texto, onPress, deshabilitado = false, pastilla = false, secundario = false, peligro = false }: Props) {
  const { color, medidas } = useTema();
  if (secundario) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: deshabilitado }}
        disabled={deshabilitado}
        onPress={onPress}
        style={({ pressed }) => [styles.base, styles.secundario, { backgroundColor: pressed ? color.surface2 : color.surface, opacity: deshabilitado ? 0.4 : 1 }]}
      >
        <Text style={{ color: peligro ? color.bad : color.accent, fontSize: 17 }}>{texto}</Text>
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: deshabilitado }}
      disabled={deshabilitado}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        { minHeight: pastilla ? 48 : medidas.controlHeight, borderRadius: pastilla ? 24 : medidas.controlRadius, backgroundColor: color.btn, opacity: deshabilitado ? 0.4 : pressed ? 0.85 : 1 },
      ]}
    >
      <Text style={[styles.texto, { color: color.btnInk, fontSize: medidas.controlFont }]}>{texto}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  texto: { fontWeight: "600" },
  secundario: { minHeight: 50, borderRadius: Platform.OS === "android" ? 16 : 10 },
});
