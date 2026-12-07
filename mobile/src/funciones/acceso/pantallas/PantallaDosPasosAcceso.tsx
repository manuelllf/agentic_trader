import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { ErrorApi } from "@/compartido/api/Api";
import { useVerificarAcceso } from "../consultas/acceso";

const LONGITUD_CODIGO = 6;

/** Código de dos pasos al entrar (pantalla 9): el de la app de códigos, para completar el acceso. */
export function PantallaDosPasosAcceso() {
  const t = useTranslations();
  const router = useRouter();
  const { color, medidas } = useTema();
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const verificar = useVerificarAcceso();

  const enviar = () => {
    if (codigo.length !== LONGITUD_CODIGO || verificar.isPending) return;
    setError(null);
    verificar.mutate(codigo, {
      onSuccess: () => router.replace("/liga"),
      onError: (fallo) => {
        setCodigo("");
        setError(fallo instanceof ErrorApi ? t("app_error_generico") : t("account_codigo_invalido"));
      },
    });
  };

  return (
    <PaginaDetalle titulo={t("account_verificacion")}>
      <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("account_verif_codigo_cab")}</Text>
      <View style={[styles.caja, { backgroundColor: color.surface, borderRadius: medidas.controlRadius }]}>
        <TextInput
          value={codigo}
          onChangeText={(v) => { setCodigo(v.replace(/\D/g, "").slice(0, LONGITUD_CODIGO)); setError(null); }}
          keyboardType="number-pad"
          maxLength={LONGITUD_CODIGO}
          textContentType="oneTimeCode"
          autoFocus
          accessibilityLabel={t("account_verif_codigo_cab")}
          style={[styles.campo, { color: color.ink }]}
        />
      </View>
      {error ? <Mensaje texto={error} /> : null}
      <Boton texto={t("account_verificar")} onPress={enviar} deshabilitado={codigo.length !== LONGITUD_CODIGO || verificar.isPending} />
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  pagina: { flex: 1, padding: 20, gap: 16 },
  caja: { paddingHorizontal: 14, minHeight: 56, justifyContent: "center" },
  campo: { fontSize: 24, letterSpacing: 8, textAlign: "center", paddingVertical: 12 },
});
