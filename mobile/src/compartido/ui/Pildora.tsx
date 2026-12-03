import { StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

export type Tono = "bien" | "mal" | "neutro";

type Props = { texto: string; tono?: Tono };

/** Etiqueta corta de estado. Verde y rojo solo se usan con signo o texto, nunca solo por color. */
export function Pildora({ texto, tono = "neutro" }: Props) {
  const { color, medidas } = useTema();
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
});
