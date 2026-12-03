import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";

type Props = { onReintentar: () => void };

/** Pantalla 4 (error). Se enseña cuando algo se rompe de forma no esperada. */
export function PantallaError({ onReintentar }: Props) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  return (
    <View style={[styles.caja, { backgroundColor: color.bg }]}>
      <Text style={[styles.titulo, { color: color.ink }]}>{t("system_error_titulo")}</Text>
      <Boton texto={t("system_error_reintentar")} onPress={onReintentar} />
      <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("system_error_gracias")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { flex: 1, justifyContent: "center", gap: 16, padding: 24 },
  titulo: { fontSize: 22, fontWeight: "700" },
});
