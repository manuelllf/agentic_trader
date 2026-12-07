import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";

/** Pantalla para rutas que no existen o ya no están disponibles. */
export function PantallaNoEncontrado() {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  return (
    <View style={[styles.caja, { backgroundColor: color.bg }]}>
      <HaloAmbiental />
      <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
        {t("system_no_encontrada")}
      </Text>
      <Text style={[styles.frase, { color: color.ink2 }]}>{t("system_direccion_no_existe")}</Text>
      <Boton texto={t("system_volver_portada")} onPress={() => router.replace("/")} />
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { flex: 1, justifyContent: "center", gap: 14, paddingHorizontal: 24 },
  titulo: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
});
