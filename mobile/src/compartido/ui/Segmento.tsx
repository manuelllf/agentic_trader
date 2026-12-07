import { Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Opcion<T extends string> = { valor: T; texto: string };
type Props<T extends string> = {
  opciones: readonly Opcion<T>[];
  valor: T | null;
  alElegir: (valor: T) => void;
  estilo?: ViewStyle;
  /** Versión compacta (maqueta `.cr-etapas` / `.cr-seg-pequeno`): 36 de alto, esquinas de 10 y texto de 13. */
  compacto?: boolean;
};

const ANDROID = Platform.OS === "android";

/**
 * Segmentado de las maquetas (`.lv-seg`): pista gris de 44 y la opción activa en un pulgar.
 * iOS: pulgar elevado con sombra suave. Android: pulgar tonal (secondary container), sin sombra.
 */
export function Segmento<T extends string>({ opciones, valor, alElegir, estilo, compacto = false }: Props<T>) {
  const { color } = useTema();
  return (
    <View style={[styles.pista, compacto && styles.pistaCompacta, { backgroundColor: color.surface2 }, estilo]} accessibilityRole="tablist">
      {opciones.map((o) => {
        const activo = o.valor === valor;
        return (
          <Pressable
            key={o.valor}
            accessibilityRole="tab"
            accessibilityState={{ selected: activo }}
            onPress={() => alElegir(o.valor)}
            style={[
              styles.boton,
              compacto && styles.botonCompacto,
              activo && (ANDROID ? { backgroundColor: color.pill } : [styles.pulgarIos, { backgroundColor: color.raised }]),
            ]}
          >
            <Text numberOfLines={1} style={[styles.texto, compacto && styles.textoCompacto, { color: activo ? color.ink : color.muted }]}>{o.texto}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  pista: { flexDirection: "row", height: 44, padding: 2, borderRadius: 12 },
  pistaCompacta: { height: 36, borderRadius: 10 },
  boton: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 10, paddingHorizontal: 6 },
  botonCompacto: { borderRadius: 8, paddingHorizontal: 2 },
  pulgarIos: { shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  texto: { fontSize: 15, fontWeight: "600" },
  textoCompacto: { fontSize: 13 },
});
