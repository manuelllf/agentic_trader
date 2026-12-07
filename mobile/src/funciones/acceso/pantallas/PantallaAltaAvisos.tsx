import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { SIN_TOKEN, useActivarDispositivo } from "@/compartido/liga/avisos";

/** Alta de avisos: hoja tras apuntarse por primera vez, con botón principal y neutro. */
export function PantallaAltaAvisos() {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const activar = useActivarDispositivo();
  const [, setPreguntado] = usePreferencia<"si" | "no">("avisos.preguntado", "no", ["si", "no"]);
  const [, setDispositivo] = usePreferencia<"activo" | "apagado">("avisos.dispositivo", "apagado", ["activo", "apagado"]);
  const [error, setError] = useState<string | null>(null);

  const cerrar = () => {
    setPreguntado("si");
    router.back();
  };

  const permitir = () => {
    setError(null);
    activar.mutate(undefined, {
      onSuccess: (permiso) => {
        if (permiso === "concedido") setDispositivo("activo");
        cerrar();
      },
      onError: (e) => setError(e.message === SIN_TOKEN ? t("app_avisos_sin_configurar") : t("account_avisos_error")),
    });
  };

  return (
    <PaginaDetalle hoja titulo={t("account_avisos_alta_titulo")}>
      <View style={styles.bloque}>
        <Text style={[styles.frase, { color: color.ink2 }]}>{t("account_avisos_alta_texto")}</Text>
        <Mensaje texto={error} />
        <View style={styles.botones}>
          <Boton texto={t("account_avisos_alta_activar")} onPress={permitir} deshabilitado={activar.isPending} />
          <Boton neutro texto={t("account_avisos_alta_continuar")} onPress={cerrar} />
        </View>
      </View>
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 14 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  botones: { gap: 10, marginTop: 4 },
});
