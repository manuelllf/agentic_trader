import { StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

/**
 * Título grande dentro del contenido de una pantalla de detalle (maqueta: 28/700 y la explicación en gris debajo).
 * Va con `tituloAlBajar` en la página para que la barra no lo repita hasta que se va.
 */
export function TituloPagina({ titulo, descripcion }: { titulo: string; descripcion?: string }) {
  const { color } = useTema();
  return (
    <View style={styles.caja}>
      <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>{titulo}</Text>
      {descripcion ? <Text style={[styles.descripcion, { color: color.muted }]}>{descripcion}</Text> : null}
    </View>
  );
}

/** Baldosa del ticker (maqueta de la ventana de cambios): gris, 36 × 36 y esquinas de 8. */
export function BaldosaTicker({ ticker }: { ticker: string }) {
  const { color } = useTema();
  return (
    <View style={[styles.baldosa, { backgroundColor: color.surface2 }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.ticker, { color: color.muted }]}>{ticker}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { gap: 6 },
  titulo: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.4 },
  descripcion: { fontSize: 15, lineHeight: 20 },
  baldosa: { width: 36, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 2 },
  ticker: { fontSize: 11, fontWeight: "700" },
});
