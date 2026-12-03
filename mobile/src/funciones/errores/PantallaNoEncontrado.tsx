import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";

/** Pantalla 4 (no encontrado). Para rutas que no existen o ya no están disponibles. */
export function PantallaNoEncontrado() {
  const t = useTranslations();
  const router = useRouter();
  const { color, medidas } = useTema();
  return (
    <View style={[styles.caja, { backgroundColor: color.bg }]}>
      <Text style={[styles.titulo, { color: color.ink }]}>{t("system_no_encontrada")}</Text>
      <Text style={{ color: color.ink2, fontSize: medidas.controlFont, lineHeight: 22 }}>{t("system_direccion_no_existe")}</Text>
      <Boton texto={t("system_volver_portada")} onPress={() => router.replace("/")} />
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { flex: 1, justifyContent: "center", gap: 16, padding: 24 },
  titulo: { fontSize: 22, fontWeight: "700" },
});
