import { useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Campo } from "@/compartido/ui/Campo";
import { Cabecera } from "@/compartido/ui/Cabecera";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { useRecuperar } from "../consultas/acceso";

/** Pide el enlace para restablecer la contraseña (pantalla 10). Siempre responde lo mismo. */
export function PantallaRecuperar() {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const [email, setEmail] = useState("");
  const [enviado, setEnviado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recuperar = useRecuperar();

  const enviar = () => {
    setError(null);
    recuperar.mutate(email, {
      onSuccess: () => setEnviado(true),
      onError: () => setError(t("app_error_generico")),
    });
  };

  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]} keyboardShouldPersistTaps="handled">
      <Cabecera titulo={t("auth_recuperar_contrasena")} />
      {enviado ? (
        <Text style={{ color: color.ink2, fontSize: medidas.controlFont, lineHeight: 22 }}>{t("auth_correo_enviado_generico")}</Text>
      ) : (
        <>
          <Campo placeholder={t("auth_email_cuenta")} value={email} onChangeText={setEmail} keyboardType="email-address" textContentType="emailAddress" />
          <Mensaje texto={error} />
          <Boton texto={recuperar.isPending ? t("auth_enviando") : t("auth_enviar_enlace")} onPress={enviar} deshabilitado={recuperar.isPending || !email.trim()} />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ pagina: { padding: 20, gap: 12 } });
