import { Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

export type OpcionSegmento<T extends string> = { valor: T; texto: string };
export type PropsSegmento<T extends string> = {
  opciones: readonly OpcionSegmento<T>[];
  valor: T | null;
  alElegir: (valor: T) => void;
  estilo?: ViewStyle;
  /** Versión compacta (maqueta `.seg.fil`): 38 de alto y texto de 14. */
  compacto?: boolean;
};

/**
 * Segmentado Material 3 Expressive para Android (maqueta `.and .seg`): cápsula con esquinas de 22,
 * pulgar tonal `accentBg` sin sombra y ripple acotado. En iOS se usa `Segmento.ios.tsx` (SwiftUI Picker).
 */
export function Segmento<T extends string>({ opciones, valor, alElegir, estilo, compacto = false }: PropsSegmento<T>) {
  const { color } = useTema();
  return (
    <View
      style={[styles.pista, compacto && styles.pistaCompacta, { backgroundColor: color.surface2 }, estilo]}
      accessibilityRole="tablist"
    >
      {opciones.map((o) => {
        const activo = o.valor === valor;
        return (
          <View
            key={o.valor}
            style={[
              styles.celda,
              compacto && styles.celdaCompacta,
              activo && { backgroundColor: color.accentBg },
            ]}
          >
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: activo }}
              android_ripple={{ color: color.accentBg, borderless: false }}
              onPress={() => alElegir(o.valor)}
              style={[styles.boton, compacto && styles.botonCompacto]}
            >
              <Text
                numberOfLines={1}
                style={[styles.texto, compacto && styles.textoCompacto, { color: activo ? color.ink : color.muted }]}
              >
                {o.texto}
              </Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  pista: { flexDirection: "row", minHeight: 44, padding: 3, borderRadius: 22, gap: 2 },
  pistaCompacta: { minHeight: 40, borderRadius: 20 },
  celda: { flex: 1, borderRadius: 19, overflow: "hidden" },
  celdaCompacta: { borderRadius: 17 },
  boton: { flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  botonCompacto: { minHeight: 34, paddingHorizontal: 4 },
  texto: { fontSize: 15, fontWeight: "600" },
  textoCompacto: { fontSize: 14 },
});
