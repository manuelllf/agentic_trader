import { StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Props = { nombre: string; tamano?: number };

/** Escudo provisional con la inicial. Los escudos reales llegan con las fichas de empresa (F4). */
export function Escudo({ nombre, tamano = 32 }: Props) {
  const { color } = useTema();
  const inicial = nombre.trim().charAt(0).toUpperCase() || "?";
  return (
    <View
      accessible={false}
      style={[styles.caja, { width: tamano, height: tamano, borderRadius: tamano / 2, backgroundColor: color.accentBg, borderColor: color.crestRing }]}
    >
      <Text style={{ color: color.accent, fontSize: tamano * 0.42, fontWeight: "700" }}>{inicial}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth },
});
