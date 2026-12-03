import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Campo } from "@/compartido/ui/Campo";
import { Cabecera } from "@/compartido/ui/Cabecera";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { claveDeError, useEntrar } from "../consultas/acceso";

/** Entrar con usuario o correo y contraseña (pantalla 7). */
export function PantallaEntrar() {
  const t = useTranslations();
  const router = useRouter();
  const { color, medidas } = useTema();
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const entrar = useEntrar();

  const enviar = () => {
    if (!usuario.trim() || !clave) return;
    setError(null);
    entrar.mutate({ usuario, clave }, {
      onSuccess: () => router.replace("/liga"),
      onError: (fallo) => {
        const motivo = claveDeError(fallo);
        setError(t(motivo === "credenciales" ? "auth_credenciales_incorrectas"
          : motivo === "muchos" ? "auth_muchos_intentos"
          : motivo === "cerrado" ? "auth_registro_cerrado" : "app_error_generico"));
      },
    });
  };

  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]} keyboardShouldPersistTaps="handled">
      <Cabecera titulo={t("auth_entrar")} />
      <Campo placeholder={t("auth_usuario_email")} value={usuario} onChangeText={setUsuario} keyboardType="email-address" textContentType="username" returnKeyType="next" />
      <Campo placeholder={t("auth_contrasena")} value={clave} onChangeText={setClave} secureTextEntry textContentType="password" returnKeyType="go" onSubmitEditing={enviar} />
      <Mensaje texto={error} />
      <Boton texto={entrar.isPending ? t("auth_entrando") : t("auth_entrar")} onPress={enviar} deshabilitado={entrar.isPending || !usuario.trim() || !clave} />
      <Pressable accessibilityRole="link" onPress={() => router.push("/(acceso)/recuperar")} style={styles.enlace}>
        <Text style={{ color: color.accent, fontSize: medidas.controlFont }}>{t("auth_olvide_contrasena")}</Text>
      </Pressable>
      <View style={styles.pie}>
        <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("auth_sin_cuenta_pregunta")}</Text>
        <Pressable accessibilityRole="link" onPress={() => router.replace("/(acceso)/registrar")}>
          <Text style={{ color: color.accent, fontWeight: "600", fontSize: medidas.infoSize }}>{t("auth_crear_cuenta")}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pagina: { padding: 20, gap: 12 },
  enlace: { alignSelf: "center", minHeight: 44, justifyContent: "center" },
  pie: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 16, flexWrap: "wrap" },
});
