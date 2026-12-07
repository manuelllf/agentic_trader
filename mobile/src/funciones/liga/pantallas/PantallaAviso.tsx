import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Vacio } from "@/compartido/ui/Vacio";
import { useListaAvisos } from "../consultas/avisos";
import { cuando, textoAviso } from "../avisos/textoAviso";

/** Detalle de un aviso (R28): título en la cabecera de la hoja, frase, fecha y botón principal. */
export function PantallaAviso({ id }: { id: number }) {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const sesion = useSesion();
  const dentro = sesion.estado === "dentro";
  const lista = useListaAvisos(dentro);

  if (sesion.estado === "cargando" || (dentro && lista.isPending)) {
    return (
      <PaginaDetalle hoja titulo={t("app_avisos")}>
        <View style={{ gap: 12, paddingVertical: 8 }}>
          <Esqueleto alto={48} ancho="100%" />
          <Esqueleto alto={20} ancho="45%" />
          <Esqueleto alto={50} ancho="100%" />
        </View>
      </PaginaDetalle>
    );
  }

  if (!dentro) {
    return (
      <PaginaDetalle hoja titulo={t("app_avisos")}>
        <Vacio titulo={t("app_liga_avisos_sin_sesion_t")} texto={t("app_liga_avisos_sin_sesion_d")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.replace("/(acceso)/entrar")} />
      </PaginaDetalle>
    );
  }

  if (lista.isError || !lista.data) {
    return (
      <PaginaDetalle hoja titulo={t("app_avisos")}>
        <Vacio titulo={t("league_error_clasificacion")} />
        <Boton texto={t("system_error_reintentar")} onPress={() => lista.refetch()} />
      </PaginaDetalle>
    );
  }

  const aviso = lista.data.avisos.find((a) => a.id === id);
  const texto = aviso ? textoAviso(aviso, t, locale) : null;
  if (!aviso || !texto) {
    return (
      <PaginaDetalle hoja titulo={t("app_avisos")}>
        <Vacio titulo={t("app_liga_avisos_no_encontrado")} />
      </PaginaDetalle>
    );
  }

  return (
    <PaginaDetalle hoja titulo={texto.titulo}>
      <Text style={[styles.frase, { color: color.ink2 }]}>{texto.texto}</Text>
      <Text style={[styles.cuando, { color: color.muted }]}>{cuando(aviso.creado, new Date(), locale)}</Text>
      {texto.ir && (
        <Boton
          texto={t(texto.ir === "cartera" ? "app_avisos_ver_cartera" : "app_avisos_ver_clasificacion")}
          onPress={() => router.replace(texto.ir === "cartera" ? "/(pestanas)/mias" : "/(pestanas)/liga")}
        />
      )}
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  frase: { fontSize: 19, lineHeight: 26, fontWeight: "500" },
  cuando: { fontSize: 13, lineHeight: 18, marginTop: -8, marginBottom: 6 },
});
