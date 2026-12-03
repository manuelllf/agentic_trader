import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesion, useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Campo } from "@/compartido/ui/Campo";
import { Cabecera } from "@/compartido/ui/Cabecera";
import { Mensaje } from "@/compartido/ui/Mensaje";

const CLAVE = /^(?=.*\p{Lu})(?=.*[^\p{L}\p{N}\s]).{8,200}$/u;

/** Nueva contraseña (pantalla 11). Se abre desde el enlace del correo; sin sesión de recuperación, el enlace no vale. */
export function PantallaRestablecer() {
  const t = useTranslations();
  const router = useRouter();
  const sesion = useSesion();
  const sesiones = useSesiones();
  const { color, medidas } = useTema();
  const [clave, setClave] = useState("");
  const [repite, setRepite] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [hecho, setHecho] = useState(false);

  if (sesion.estado === "fuera") {
    return (
      <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]}>
        <Cabecera titulo={t("auth_nueva_contrasena")} />
        <Text style={{ color: color.ink2, fontSize: medidas.controlFont, lineHeight: 22 }}>{t("auth_enlace_invalido")}</Text>
        <Boton texto={t("auth_otro_enlace")} onPress={() => router.replace("/(acceso)/recuperar")} />
      </ScrollView>
    );
  }

  const guardar = async () => {
    if (!CLAVE.test(clave)) return setError(t("auth_clave_revisa"));
    if (clave !== repite) return setError(t("auth_contrasenas_distintas"));
    setError(null);
    setGuardando(true);
    try {
      await sesiones.cambiarClave(clave);
      setHecho(true);
    } catch {
      setError(t("auth_cambio_clave_fallo"));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]} keyboardShouldPersistTaps="handled">
      <Cabecera titulo={t("auth_nueva_contrasena")} />
      {hecho ? (
        <>
          <Text style={{ color: color.ink2, fontSize: medidas.controlFont, lineHeight: 22 }}>{t("auth_clave_cambiada")}</Text>
          <Boton texto={t("auth_ir_liga")} onPress={() => router.replace("/liga")} />
        </>
      ) : (
        <>
          <Campo placeholder={t("auth_nueva_contrasena")} value={clave} onChangeText={setClave} secureTextEntry textContentType="newPassword" />
          <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("auth_clave_requisitos")}</Text>
          <Campo placeholder={t("auth_confirmar_contrasena")} value={repite} onChangeText={setRepite} secureTextEntry textContentType="newPassword" />
          <Mensaje texto={error} />
          <Boton texto={guardando ? t("auth_guardando") : t("auth_guardar_contrasena")} onPress={guardar} deshabilitado={guardando} />
        </>
      )}
      <Pressable accessibilityRole="link" onPress={() => router.replace("/liga")} style={styles.enlace}>
        <Text style={{ color: color.accent, fontSize: medidas.controlFont }}>{t("auth_volver_entrar")}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pagina: { padding: 20, gap: 12 },
  enlace: { alignSelf: "center", minHeight: 44, justifyContent: "center" },
});
