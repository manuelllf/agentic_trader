import { StyleSheet, View } from "react-native";
import { Esqueleto } from "@/compartido/ui/Esqueleto";

/** Esqueleto con la misma silueta que una página de Mías mientras cargan las estrategias. */
export function EsqueletoMias() {
  return (
    <View style={styles.raiz}>
      <View style={styles.top}>
        <Esqueleto alto={54} ancho={54} radio={16} />
        <View style={styles.titulos}>
          <Esqueleto alto={24} ancho="70%" radio={8} />
          <Esqueleto alto={16} ancho="46%" radio={6} />
        </View>
      </View>

      <View style={styles.cifra}>
        <Esqueleto alto={52} ancho={132} radio={12} />
        <Esqueleto alto={34} ancho={106} radio={8} />
      </View>

      <View style={styles.curva}>
        <Esqueleto alto="100%" ancho="100%" radio={16} />
      </View>

      <View style={styles.movimientos}>
        <View style={styles.col}>
          <Esqueleto alto={14} ancho="65%" radio={6} />
          <Esqueleto alto={20} ancho="82%" radio={7} />
          <Esqueleto alto={15} ancho="44%" radio={6} />
        </View>
        <View style={styles.col}>
          <Esqueleto alto={14} ancho="55%" radio={6} />
          <Esqueleto alto={20} ancho="78%" radio={7} />
          <Esqueleto alto={15} ancho="44%" radio={6} />
        </View>
      </View>

      <Esqueleto alto={50} ancho="100%" radio={25} />
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1, paddingHorizontal: 16, paddingTop: 18 },
  top: { flexDirection: "row", alignItems: "center", gap: 14 },
  titulos: { flex: 1, gap: 8 },
  cifra: { flexDirection: "row", alignItems: "flex-end", gap: 12, marginTop: 22 },
  curva: { flex: 1, minHeight: 80, marginTop: 18, marginBottom: 14 },
  movimientos: { flexDirection: "row", gap: 16, marginBottom: 16 },
  col: { flex: 1, gap: 6 },
});
