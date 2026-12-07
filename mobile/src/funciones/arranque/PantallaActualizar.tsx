import { Linking, Platform, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";
import { Marca } from "@/compartido/ui/Marca";

const TIENDA: string | null = Platform.OS === "ios"
  ? null
  : "https://play.google.com/store/apps/details?id=app.vennett";

/** Modal fijo: la versión instalada es anterior a la mínima y requiere actualización. */
export function PantallaActualizar() {
  const t = useTranslations();
  const { color } = useTema();
  return (
    <View style={[styles.caja, { backgroundColor: color.bg }]}>
      <HaloAmbiental />
      <Marca alto={24} />
      <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
        {t("app_actualizar_titulo")}
      </Text>
      <Text style={[styles.frase, { color: color.ink2 }]}>{t("app_actualizar_texto")}</Text>
      {TIENDA ? <Boton texto={t("app_actualizar_boton")} onPress={() => void Linking.openURL(TIENDA)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { flex: 1, justifyContent: "center", gap: 14, paddingHorizontal: 24 },
  titulo: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5, marginTop: 8 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
});
