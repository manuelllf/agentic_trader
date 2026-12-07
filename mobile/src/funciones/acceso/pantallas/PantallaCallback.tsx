import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";

/** Vuelve del enlace del correo o de Google: canjea el código por una sesión y sigue al paso que toca. */
export function PantallaCallback() {
  const t = useTranslations();
  const router = useRouter();
  const sesiones = useSesiones();
  const { color } = useTema();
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
      .catch(() => {
        if (activo) setFallo(true);
      });
    return () => {
      activo = false;
    };
  }, [code, router, sesiones]);

  if (!fallo && code) {
    return (
      <View style={[styles.centro, { backgroundColor: color.bg }]}>
        <HaloAmbiental />
        <ActivityIndicator color={color.muted} />
      </View>
    );
  }
  return (
    <View style={[styles.pagina, { backgroundColor: color.bg }]}>
      <HaloAmbiental />
      <Text style={[styles.frase, { color: color.ink2 }]}>{t("auth_enlace_invalido")}</Text>
      <Boton texto={t("auth_otro_enlace")} onPress={() => router.replace("/(acceso)/enlace")} />
    </View>
  );
}

const styles = StyleSheet.create({
  centro: { flex: 1, alignItems: "center", justifyContent: "center" },
  pagina: { flex: 1, paddingHorizontal: 24, gap: 16, justifyContent: "center" },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
});
