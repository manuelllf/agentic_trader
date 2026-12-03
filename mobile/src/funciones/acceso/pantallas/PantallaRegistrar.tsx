import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Campo } from "@/compartido/ui/Campo";
import { Cabecera } from "@/compartido/ui/Cabecera";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { claveDeError, useRegistrar } from "../consultas/acceso";

const ALIAS = /^[a-z0-9_.]{3,20}$/;
const CLAVE = /^(?=.*\p{Lu})(?=.*[^\p{L}\p{N}\s]).{8,200}$/u;

/** Alta con correo, nombre de usuario, contraseña, edad y términos (pantalla 8). */
export function PantallaRegistrar() {
  const t = useTranslations();
  const router = useRouter();
  const { color, medidas } = useTema();
  const [email, setEmail] = useState("");
  const [alias, setAlias] = useState("");
  const [clave, setClave] = useState("");
  const [repite, setRepite] = useState("");
  const [edad, setEdad] = useState("");
  const [terminos, setTerminos] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const registrar = useRegistrar();

  const validar = (): string | null => {
    if (!ALIAS.test(alias.trim().toLowerCase())) return t("auth_alias_no_valido");
    if (!CLAVE.test(clave)) return t("auth_clave_revisa");
    if (clave !== repite) return t("auth_contrasenas_distintas");
    const anios = Number.parseInt(edad, 10);
    if (!Number.isInteger(anios)) return t("auth_edad_no_valida");
    if (anios < 14) return t("auth_edad_minima");
    if (!terminos) return t("auth_completa_campos");
    return null;
  };

  const enviar = () => {
    const fallo = validar();
    setError(fallo);
    if (fallo) return;
    registrar.mutate(
      { email: email.trim(), alias: alias.trim().toLowerCase(), clave, edad: Number.parseInt(edad, 10) },
      {
        onSuccess: () => router.replace("/(acceso)/entrar"),
        onError: (e) => setError(claveDeError(e) === "cerrado" ? t("auth_registro_cerrado") : t("app_error_generico")),
      },
    );
  };

  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]} keyboardShouldPersistTaps="handled">
      <Cabecera titulo={t("auth_crear_cuenta")} />
      <Campo placeholder={t("auth_email")} value={email} onChangeText={setEmail} keyboardType="email-address" textContentType="emailAddress" />
      <Campo placeholder={t("auth_nombre_usuario")} value={alias} onChangeText={setAlias} />
      <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("auth_ayuda_alias")}</Text>
      <Campo placeholder={t("auth_contrasena")} value={clave} onChangeText={setClave} secureTextEntry textContentType="newPassword" />
      <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("auth_clave_requisitos")}</Text>
      <Campo placeholder={t("auth_confirmar_contrasena")} value={repite} onChangeText={setRepite} secureTextEntry textContentType="newPassword" />
      <Campo placeholder={t("auth_edad_etiqueta")} value={edad} onChangeText={setEdad} keyboardType="number-pad" />
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: terminos }} onPress={() => setTerminos(!terminos)} style={styles.fila}>
        <View style={[styles.marca, { borderColor: color.line2, backgroundColor: terminos ? color.btn : "transparent" }]} />
        <Text style={{ color: color.ink2, fontSize: medidas.controlFont, flex: 1 }}>{t("app_registro_terminos")}</Text>
      </Pressable>
      <Mensaje texto={error} />
      <Boton texto={registrar.isPending ? t("auth_creando_cuenta") : t("auth_crear_cuenta")} onPress={enviar} deshabilitado={registrar.isPending} />
      <View style={styles.pie}>
        <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("auth_con_cuenta_pregunta")}</Text>
        <Pressable accessibilityRole="link" onPress={() => router.replace("/(acceso)/entrar")}>
          <Text style={{ color: color.accent, fontWeight: "600", fontSize: medidas.infoSize }}>{t("auth_entrar")}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pagina: { padding: 20, gap: 12 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  marca: { width: 22, height: 22, borderRadius: 6, borderWidth: 1 },
  pie: { flexDirection: "row", justifyContent: "center", gap: 6, flexWrap: "wrap" },
});
