import { StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Props = { titulo: string; texto?: string };

/** Estado vacío: explica qué aparecerá aquí, sin dibujos ni textos de relleno. */
export function Vacio({ titulo, texto }: Props) {
  const { color, medidas } = useTema();
  return (
    <View style={styles.caja}>
      <Text style={{ color: color.ink, fontSize: medidas.controlFont + 2, fontWeight: "700", textAlign: "center" }}>{titulo}</Text>
      {texto && <Text style={{ color: color.muted, fontSize: medidas.controlFont, textAlign: "center", lineHeight: 22 }}>{texto}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { gap: 8, paddingVertical: 32, paddingHorizontal: 24, alignItems: "center" },
});
