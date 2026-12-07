import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";

type Props = { onReintentar: () => void };

/** Error inesperado de la aplicación, con el lenguaje visual de la maqueta. */
export function PantallaError({ onReintentar }: Props) {
  const t = useTranslations();
  const { color } = useTema();
  return (
    <View style={[styles.caja, { backgroundColor: color.bg }]}>
      <HaloAmbiental />
      <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
        {t("system_error_titulo")}
      </Text>
      <Text style={[styles.frase, { color: color.ink2 }]}>{t("system_error_gracias")}</Text>
      <Boton texto={t("system_error_reintentar")} onPress={onReintentar} />
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { flex: 1, justifyContent: "center", gap: 14, paddingHorizontal: 24 },
  titulo: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
});
