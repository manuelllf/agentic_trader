import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";

/** Vuelve del enlace del correo o de Google: canjea el código por una sesión y sigue al paso que toca. */
export function PantallaCallback() {
  const t = useTranslations();
  const router = useRouter();
  const sesiones = useSesiones();
  const { color, medidas } = useTema();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    if (!code) return;
    let activo = true;
    sesiones.canjearCodigo(code)
      .then(() => sesiones.niveles())
      .then((niveles) => {
        if (!activo) return;
        router.replace(niveles.siguiente === "aal2" && niveles.actual !== "aal2" ? "/(acceso)/dos-pasos" : "/liga");
      })
      .catch(() => { if (activo) setFallo(true); });
    return () => { activo = false; };
  }, [code, router, sesiones]);

  if (!fallo && code) return <ActivityIndicator style={{ flex: 1, backgroundColor: color.bg }} color={color.muted} />;
  return (
    <View style={[styles.pagina, { backgroundColor: color.bg }]}>
      <Text style={{ color: color.ink, fontSize: medidas.controlFont, lineHeight: 22 }}>{t("auth_enlace_invalido")}</Text>
      <Pressable accessibilityRole="link" onPress={() => router.replace("/(acceso)/enlace")} style={styles.boton}>
        <Text style={{ color: color.accent, fontWeight: "600", fontSize: medidas.controlFont }}>{t("auth_otro_enlace")}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  pagina: { flex: 1, padding: 24, gap: 16, justifyContent: "center" },
  boton: { minHeight: 44, justifyContent: "center" },
});
