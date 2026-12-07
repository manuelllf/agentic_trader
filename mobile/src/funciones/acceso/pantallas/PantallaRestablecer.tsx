import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesion, useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { CampoAcceso } from "./PiezasAcceso";

const CLAVE = /^(?=.*\p{Lu})(?=.*[^\p{L}\p{N}\s]).{8,200}$/u;

/** Nueva contraseña desde el enlace de recuperación, con el diseño de R32. */
export function PantallaRestablecer() {
  const t = useTranslations();
  const router = useRouter();
  const sesion = useSesion();
  const sesiones = useSesiones();
  const { color } = useTema();
  const [clave, setClave] = useState("");
  const [repite, setRepite] = useState("");
  const [ver, setVer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [hecho, setHecho] = useState(false);

  if (sesion.estado === "fuera") {
    return (
      <PaginaDetalle titulo={t("auth_nueva_contrasena")}>
        <View style={styles.bloque}>
          <Text style={[styles.frase, { color: color.ink2 }]}>{t("auth_enlace_invalido")}</Text>
          <Boton texto={t("auth_otro_enlace")} onPress={() => router.replace("/(acceso)/recuperar")} />
        </View>
      </PaginaDetalle>
    );
  }

  const guardar = async () => {
    if (!CLAVE.test(clave)) {
      setError(t("auth_clave_revisa"));
      return;
    }
    if (clave !== repite) {
      setError(t("auth_contrasenas_distintas"));
      return;
    }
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

  const ojo = {
    visible: ver,
    onPress: () => setVer((v) => !v),
    etiqueta: ver ? t("auth_ocultar_contrasena") : t("auth_mostrar_contrasena"),
  };

  return (
    <PaginaDetalle titulo={t("auth_nueva_contrasena")}>
      <View style={styles.bloque}>
        {hecho ? (
          <>
            <Text style={[styles.frase, { color: color.ink2 }]}>{t("auth_clave_cambiada")}</Text>
            <Boton texto={t("auth_ir_liga")} onPress={() => router.replace("/liga")} />
          </>
        ) : (
          <>
            <CampoAcceso
              placeholder={t("auth_nueva_contrasena")}
              value={clave}
              onChangeText={(v) => {
                setClave(v);
                setError(null);
              }}
              secureTextEntry={!ver}
              textContentType="newPassword"
              ojo={ojo}
            />
            <CampoAcceso
              placeholder={t("auth_confirmar_contrasena")}
              value={repite}
              onChangeText={(v) => {
                setRepite(v);
                setError(null);
              }}
              secureTextEntry={!ver}
              textContentType="newPassword"
              returnKeyType="done"
              onSubmitEditing={() => void guardar()}
              ojo={ojo}
            />
            <Text style={[styles.mini, { color: color.muted }]}>{t("auth_clave_requisitos")}</Text>
            <Mensaje texto={error} />
            <Boton
              texto={guardando ? t("auth_guardando") : t("auth_guardar_contrasena")}
              onPress={() => void guardar()}
              deshabilitado={guardando || !clave || !repite}
            />
          </>
        )}
        <Pressable accessibilityRole="link" onPress={() => router.replace("/liga")} hitSlop={8} style={styles.enlace}>
          <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("auth_volver_entrar")}</Text>
        </Pressable>
      </View>
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 10 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  mini: { fontSize: 13, lineHeight: 18, paddingHorizontal: 2 },
  enlace: { alignSelf: "center", minHeight: 44, justifyContent: "center" },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
});
