import { useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useYo } from "@/compartido/liga/datos";
import { correoInicial } from "@/compartido/liga/correoAlta";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Interruptor } from "@/compartido/ui/Interruptor";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { SIN_TOKEN, useActivarDispositivo, useCorreoAvisos } from "@/compartido/liga/avisos";

/** Alta de avisos: hoja tras apuntarse por primera vez, con botón principal y neutro. */
export function PantallaAltaAvisos() {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const activar = useActivarDispositivo();
  const sesion = useSesion();
  const yo = useYo(sesion.estado === "dentro");
  const guardarCorreo = useCorreoAvisos();
  // Cuentas nuevas: el correo parte activado. Las antiguas ven lo que tenían elegido.
  const [correoElegido, setCorreoElegido] = useState<boolean | null>(null);
  const creadaEn = sesion.estado === "dentro" ? sesion.sesion.user.created_at : undefined;
  const correo = correoElegido ?? correoInicial(yo.data?.avisos_correo, creadaEn);
  const [, setPreguntado] = usePreferencia<"si" | "no">("avisos.preguntado", "no", ["si", "no"]);
  const [, setDispositivo] = usePreferencia<"activo" | "apagado">("avisos.dispositivo", "apagado", ["activo", "apagado"]);
  const [error, setError] = useState<string | null>(null);
  const [bloqueado, setBloqueado] = useState(false);

  const cerrar = () => {
    // El correo se guarda con cualquier salida, sin tocar la dirección que ya tuviera elegida.
    if (yo.data && correo !== !!yo.data.avisos_correo) {
      guardarCorreo.mutate({ activo: correo, correo: yo.data.correo_avisos ?? null });
    }
    setPreguntado("si");
    router.back();
  };

  const permitir = () => {
    setError(null);
    setBloqueado(false);
    activar.mutate(undefined, {
      onSuccess: (permiso) => {
        if (permiso === "concedido") {
          setDispositivo("activo");
          cerrar();
        } else if (permiso === "denegado") {
          setBloqueado(true);
          setError(t("app_cuenta_avisos_bloqueados"));
        } else setError(t("account_avisos_error"));
      },
      onError: (e) => setError(e.message === SIN_TOKEN ? t("app_avisos_sin_configurar") : t("account_avisos_error")),
    });
  };

  return (
    <PaginaDetalle hoja titulo={t("account_avisos_alta_titulo")}>
      <View style={styles.bloque}>
        <Text style={[styles.frase, { color: color.ink2 }]}>{t("account_avisos_alta_texto")}</Text>
        <View style={[styles.opcion, { borderColor: color.line }]}>
          <View style={styles.opcionTexto}>
            <Text style={[styles.opcionTitulo, { color: color.ink }]}>{t("account_avisos_alta_correo")}</Text>
            <Text style={[styles.opcionAyuda, { color: color.muted }]}>{t("account_avisos_alta_correo_ayuda")}</Text>
          </View>
          <Interruptor valor={correo} alCambiar={setCorreoElegido} etiqueta={t("account_avisos_alta_correo")} deshabilitado={activar.isPending} />
        </View>
        <Mensaje texto={error} />
        {bloqueado ? (
          <Boton neutro texto={t("app_cuenta_avisos_abrir_ajustes")} onPress={() => void Linking.openSettings()} />
        ) : null}
        <View style={styles.botones}>
          <Boton texto={t("account_avisos_alta_activar")} onPress={permitir} deshabilitado={activar.isPending} />
          <Boton neutro texto={t("account_avisos_alta_ahora_no")} onPress={cerrar} />
        </View>
      </View>
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 14 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  botones: { gap: 10, marginTop: 4 },
  opcion: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  opcionTexto: { flex: 1, gap: 2 },
  opcionTitulo: { fontSize: 16, fontWeight: "600" },
  opcionAyuda: { fontSize: 14, lineHeight: 20 },
});
