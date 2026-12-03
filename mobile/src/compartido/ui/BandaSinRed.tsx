import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useEnLinea } from "@/compartido/red/RedProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Pantalla 3. Banda fija arriba que aparece al perder la conexión y desaparece al recuperarla. */
export function BandaSinRed() {
  const enLinea = useEnLinea();
  const t = useTranslations();
  const { color, medidas } = useTema();
  const zona = useSafeAreaInsets();
  if (enLinea) return null;
  return (
    <View accessibilityRole="alert" style={[styles.banda, { backgroundColor: color.warn, paddingTop: zona.top + 6 }]}>
      <Text style={[styles.texto, { fontSize: medidas.infoSize, color: color.bg }]}>{t("app_sin_conexion")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banda: { paddingBottom: 6, alignItems: "center" },
  texto: { fontWeight: "600" },
});
