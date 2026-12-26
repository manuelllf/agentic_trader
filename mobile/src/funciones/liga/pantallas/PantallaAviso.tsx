import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Vacio } from "@/compartido/ui/Vacio";
import { useListaAvisos, useMarcarLeidos } from "../consultas/avisos";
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
  const marcar = useMarcarLeidos();
  const [falloMarca, setFalloMarca] = useState(false);
  const intentoRef = useRef<number | null>(null);
  const aviso = lista.data?.avisos.find((a) => a.id === id);

  // Un aviso se lee al abrirlo. Si marcar falla no se miente: sigue sin leer, se avisa
  // sin bloquear y la próxima apertura lo reintenta (la pantalla se monta de nuevo).
  useEffect(() => {
    if (aviso && !aviso.leido && intentoRef.current !== aviso.id) {
      intentoRef.current = aviso.id;
      marcar.mutate(undefined, {
        onSuccess: () => setFalloMarca(false),
        onError: () => setFalloMarca(true),
      });
    }
  }, [aviso, marcar]);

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
      {falloMarca && (
        <Text accessibilityRole="alert" style={[styles.cuando, { color: color.bad }]}>
          {t("app_error_generico")}
        </Text>
      )}
      {texto.ir && (
        <Boton
          texto={t(texto.ir === "cartera" ? "app_avisos_ver_cartera" : "app_avisos_ver_clasificacion")}
          onPress={() => {
            // Destino exacto por identidad: el servidor manda el id en los avisos nuevos
            // y el nombre en los viejos; sin ninguno se cae a la página general de Mías.
            if (texto.ir === "clasificacion") {
              router.replace("/(pestanas)/liga?vista=tabla");
              return;
            }
            const idEstrategia = typeof aviso.datos.estrategia_id === "string" ? aviso.datos.estrategia_id : "";
            const nombre = typeof aviso.datos.nombre === "string" ? aviso.datos.nombre
              : typeof aviso.datos.estrategia === "string" ? aviso.datos.estrategia : "";
            const destino = idEstrategia || nombre;
            router.replace(destino
              ? `/(pestanas)/mias?estrategia=${encodeURIComponent(destino)}`
              : "/(pestanas)/mias");
          }}
        />
      )}
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  frase: { fontSize: 19, lineHeight: 26, fontWeight: "500" },
  cuando: { fontSize: 13, lineHeight: 18, marginTop: -8, marginBottom: 6 },
});
