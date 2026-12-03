import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";

const PASOS = ["app_bienvenida_paso1", "app_bienvenida_paso2", "app_bienvenida_paso3"] as const;

/** Bienvenida de tres pasos (maqueta iOS, pantalla 6). Se ve sin cuenta. */
export function PantallaBienvenida() {
  const t = useTranslations();
  const router = useRouter();
  const { color, medidas } = useTema();
  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]}>
      <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>{t("app_bienvenida_titulo")}</Text>
      <View style={{ gap: 20, marginTop: 8 }}>
        {PASOS.map((clave) => (
          <View key={clave} style={styles.paso}>
            <Text style={{ color: color.ink, fontSize: medidas.controlFont + 2, fontWeight: "700" }}>{t(`${clave}_t`)}</Text>
            <Text style={{ color: color.ink2, fontSize: medidas.controlFont, lineHeight: 22 }}>{t(`${clave}_d`)}</Text>
          </View>
        ))}
      </View>
      <View style={styles.acciones}>
        <Boton texto={t("app_bienvenida_empezar")} onPress={() => router.push("/(acceso)/registrar")} />
        <Boton texto={t("app_bienvenida_ya_tengo")} onPress={() => router.push("/(acceso)/entrar")} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pagina: { padding: 24, paddingTop: 48, flexGrow: 1, justifyContent: "space-between" },
  titulo: { fontSize: 28, fontWeight: "700", lineHeight: 34 },
  paso: { gap: 4 },
  acciones: { gap: 12, marginTop: 32 },
});
