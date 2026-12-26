import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { ErrorApi } from "@/compartido/api/Api";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { useDestinoTrasEntrar, useVerificarAcceso } from "../consultas/acceso";
import { CampoAcceso } from "./PiezasAcceso";

const LONGITUD_CODIGO = 6;

/** Código de dos pasos al entrar: campo de 6 cifras y botón principal en el lenguaje de R33. */
export function PantallaDosPasosAcceso() {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const sesiones = useSesiones();
  const resolverDestino = useDestinoTrasEntrar();
  const verificar = useVerificarAcceso();
  const [saliendo, setSaliendo] = useState(false);

  // Sin el segundo factor no hay puerta a la cuenta, pero sí salida: cerrar la sesión
  // (también tras reiniciar la app, con la sesión aal1 guardada) y volver a entrar.
  const salir = async () => {
    if (saliendo) return;
    setSaliendo(true);
    try {
      await sesiones.cerrar();
    } catch {
      // La sesión sigue en el dispositivo: se avisa, no se navega y se puede reintentar.
      setError(t("system_operation_failed"));
      setSaliendo(false);
      return;
    }
    router.replace("/(acceso)/entrar");
  };

  const enviar = () => {
    if (codigo.length !== LONGITUD_CODIGO || verificar.isPending) return;
    setError(null);
    verificar.mutate(codigo, {
      onSuccess: () => {
        void resolverDestino().then((destino) => router.replace(destino));
      },
      onError: (fallo) => {
        setCodigo("");
        setError(fallo instanceof ErrorApi ? t("app_error_generico") : t("account_codigo_invalido"));
      },
    });
  };

  return (
    <PaginaDetalle titulo={t("account_titulo_verificacion")}>
      <View style={styles.bloque}>
        <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
          {t("account_verif_codigo_cab")}
        </Text>
        <CampoAcceso
          value={codigo}
          onChangeText={(v) => {
            setCodigo(v.replace(/\D/g, "").slice(0, LONGITUD_CODIGO));
            setError(null);
          }}
          keyboardType="number-pad"
          maxLength={LONGITUD_CODIGO}
          textContentType="oneTimeCode"
          autoFocus
          returnKeyType="done"
          onSubmitEditing={enviar}
          accessibilityLabel={t("account_verif_codigo_cab")}
          style={styles.campo}
        />
        <Mensaje texto={error} />
        <Boton
          texto={verificar.isPending ? t("account_comprobando") : t("account_verificar")}
          onPress={enviar}
          deshabilitado={codigo.length !== LONGITUD_CODIGO || verificar.isPending}
        />
        <Boton
          secundario
          texto={t("account_salir")}
          onPress={salir}
          deshabilitado={saliendo || verificar.isPending}
        />
      </View>
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 12 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
  campo: { fontSize: 24, letterSpacing: 7, textAlign: "center", fontVariant: ["tabular-nums"] },
});
