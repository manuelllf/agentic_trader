import { StyleSheet, Text, View } from "react-native";

/** Luminancia relativa (0 negro, 1 blanco) de un color #RRGGBB, para elegir la tinta legible. */
function luminancia(hex: string): number {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  if (!Number.isFinite(n) || hex.length !== 7) return 0.5;
  const canal = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(n >> 16) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}

type Props = { nombre: string; color1?: string; color2?: string; iniciales?: string | null; tamano?: number };

/**
 * Escudo de una estrategia: dos colores y las iniciales, como en la web. Si el servidor no
 * manda colores, se usa la inicial sobre un fondo neutro.
 */
export function Escudo({ nombre, color1, color2, iniciales, tamano = 32 }: Props) {
  const texto = (iniciales || nombre.trim().charAt(0)).toUpperCase() || "?";
  const tinta = luminancia(color1 ?? "#8F8A80") > 0.6 ? "#111315" : "#FFFFFF";
  return (
    <View
      accessible={false}
      style={[styles.caja, { width: tamano, height: tamano, borderRadius: tamano / 4, backgroundColor: color1 ?? "#8F8A80" }]}
    >
      <View style={[styles.franja, { backgroundColor: color2 ?? color1 ?? "#8F8A80" }]} />
      <Text style={[styles.texto, { fontSize: tamano * 0.4, color: tinta }]}>{texto}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  franja: { position: "absolute", bottom: 0, left: 0, right: 0, height: "30%", opacity: 0.85 },
  texto: { fontWeight: "700" },
});
