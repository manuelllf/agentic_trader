import { useRouter } from "expo-router";
import { Text } from "react-native";
import { useTranslations } from "use-intl";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { SIN_TOKEN, useActivarDispositivo } from "@/compartido/liga/avisos";
import { useState } from "react";

/** Alta de avisos (pantalla 13): se pregunta una vez, tras el primer apuntarse. Sin correo, solo este dispositivo. */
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
      <Text style={{ color: color.ink2, fontSize: 15, lineHeight: 22 }}>{t("account_avisos_alta_texto")}</Text>
      {error ? <Mensaje texto={error} /> : null}
      <Boton pastilla texto={t("account_avisos_alta_activar")} onPress={permitir} deshabilitado={activar.isPending} />
      <Boton secundario texto={t("account_avisos_alta_continuar")} onPress={cerrar} />
    </PaginaDetalle>
  );
}
