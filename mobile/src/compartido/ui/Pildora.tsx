import { StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

export type Tono = "bien" | "mal" | "neutro";

type Props = {
  texto: string;
  tono?: Tono;
  /** Píldora de dato de las listas (maqueta `.lv-pildora`): sólida, 70 × 32 y esquinas de 8. */
  solida?: boolean;
};

/** Etiqueta corta de estado. Verde y rojo solo se usan con signo o texto, nunca solo por color. */
export function Pildora({ texto, tono = "neutro", solida = false }: Props) {
  const { color, medidas } = useTema();
  if (solida) {
    const fondo = tono === "bien" ? color.pillGood : tono === "mal" ? color.pillBad : color.surface2;
    const tinta = tono === "neutro" ? color.ink : color.pillInk;
    return (
      <View style={[styles.solida, { backgroundColor: fondo }]}>
        <Text style={[styles.solidaTexto, { color: tinta }]}>{texto}</Text>
      </View>
    );
  }
  const fondo = tono === "bien" ? color.goodBg : tono === "mal" ? color.badBg : color.flatBg;
  const tinta = tono === "bien" ? color.good : tono === "mal" ? color.bad : color.ink2;
  return (
    <View style={[styles.caja, { backgroundColor: fondo }]}>
      <Text style={{ color: tinta, fontSize: medidas.infoSize, fontWeight: "600" }}>{texto}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  solida: { minWidth: 70, height: 32, paddingHorizontal: 10, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  solidaTexto: { fontSize: 16, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
