import { Linking, Platform, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";

// La ficha de App Store aún no existe: el identificador llega en F12. Mientras tanto el botón no aparece en iOS.
const TIENDA: string | null = Platform.OS === "ios"
  ? null
  : "https://play.google.com/store/apps/details?id=app.vennett";

/** Pantalla 2. Modal fijo: la versión instalada es anterior a la mínima. No se puede cerrar. */
export function PantallaActualizar() {
  const t = useTranslations();
  const { color, medidas } = useTema();
  return (
    <View style={[styles.caja, { backgroundColor: color.bg }]}>
      <Text style={[styles.titulo, { color: color.ink }]}>{t("app_actualizar_titulo")}</Text>
      <Text style={[styles.texto, { color: color.ink2, fontSize: medidas.controlFont }]}>{t("app_actualizar_texto")}</Text>
      {TIENDA && <Boton texto={t("app_actualizar_boton")} onPress={() => Linking.openURL(TIENDA)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { flex: 1, justifyContent: "center", gap: 16, padding: 24 },
  titulo: { fontSize: 24, fontWeight: "700" },
  texto: { lineHeight: 22 },
});
