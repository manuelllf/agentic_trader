import { useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useLocale, useTranslations } from "use-intl";
import { useRouter } from "expo-router";
import { claseSigno, fecha, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { Campana } from "@/compartido/ui/Campana";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { PaginaNivel } from "@/compartido/ui/PaginaNivel";
import { Sparkline } from "@/compartido/ui/Sparkline";
import { Escudo } from "@/compartido/ui/Escudo";
import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import type { Tono } from "@/compartido/ui/Pildora";
import { CabeceraLista, FilaRanking } from "@/compartido/ui/FilaRanking";
import { Pie } from "@/compartido/ui/Pie";
import { Segmento } from "@/compartido/ui/Segmento";
import { Vacio } from "@/compartido/ui/Vacio";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { TarjetaJornadas } from "../componentes/TarjetaJornadas";
import { useJornadasCerradas, type Signo, type VistaJornada } from "../consultas/jornadas";

import { useSesion } from "@/compartido/sesion/SesionProvider";
import { Boton } from "@/compartido/ui/Boton";
import { useClasificacion, useJornada } from "../consultas/publico";
import { usePortada, useAvisosSinLeer } from "@/compartido/liga/datos";

type Vista = "semana" | "clasificacion";

type DatoSemana = "vs" | "rent";
type DatoTabla = "vs" | "rent" | "pts";
const DATOS_SEMANA: readonly DatoSemana[] = ["vs", "rent"];
const DATOS_TABLA: readonly DatoTabla[] = ["vs", "rent", "pts"];

const ETIQUETA_DATO: Record<DatoTabla, string> = {
  vs: "league_modo_vs",
  rent: "league_orden_rentabilidad",
  pts: "league_modo_puntos",
};

const TONO: Record<"up" | "dn" | "fl", Tono> = { up: "bien", dn: "mal", fl: "neutro" };

/** Pantalla de Liga: jornada en juego, con la vista de la semana o la clasificación completa. */
export function PantallaLiga() {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const [vista, setVista] = useState<Vista>("semana");
  const [datoSemana, setDatoSemana] = usePreferencia<DatoSemana>("ranking.semana", "vs", DATOS_SEMANA);
  const [datoTabla, setDatoTabla] = usePreferencia<DatoTabla>("ranking.tabla", "vs", DATOS_TABLA);
  const portada = usePortada();
  const sesion = useSesion();
  const dentro = sesion.estado === "dentro";
  const sinLeer = useAvisosSinLeer(dentro);
  const jornadaId = portada.data?.en_juego?.id ?? portada.data?.ultima_cerrada?.jornada.id;
  const semana = useJornada(jornadaId);
  const clasificacion = useClasificacion();

  const cerradas = useJornadasCerradas(9);
  const enJuego = portada.data?.en_juego;
  const jornadasTarjeta = useMemo<VistaJornada[]>(() => {
    const lista = [...(cerradas.data ?? [])].filter((j) => j.id !== enJuego?.id);
    // La jornada en juego sale de la misma pantalla: no se pide dos veces.
    if (enJuego && semana.data) {
      const filas = semana.data.filas;
      const signos: Signo[] = filas.map((f) => {
        if (f.dif_sp === null || f.dif_sp === undefined) return "0";
        const dif = Number(f.dif_sp);
        return dif > 0 ? "+" : dif < 0 ? "-" : "0";
      });
      const sp = semana.data.jornada.sp_rentabilidad == null ? null : Number(semana.data.jornada.sp_rentabilidad);
      lista.push({ id: enJuego.id, numero: enJuego.numero, enJuego: true, signos, ganan: signos.filter((x) => x === "+").length, total: filas.length, sp });
    }
    return lista.slice(-10);
  }, [cerradas.data, enJuego, semana.data]);

  const numero = portada.data?.en_juego?.numero ?? portada.data?.ultima_cerrada?.jornada.numero;
  const total = portada.data?.temporada?.n_jornadas;
  const subtitulo = numero !== undefined && total !== undefined
    ? t("league_jornada_de", { round: numero, total })
    : undefined;

  const spSemana = semana.data?.jornada.sp_rentabilidad;
  const ciclarSemana = () => { hapticaSeleccion(); setDatoSemana(datoSemana === "vs" ? "rent" : "vs"); };
  const ciclarTabla = () => { hapticaSeleccion(); setDatoTabla(DATOS_TABLA[(DATOS_TABLA.indexOf(datoTabla) + 1) % DATOS_TABLA.length] ?? "vs"); };

  const abrirEstrategia = (id: string | null | undefined) => {
    if (id) router.push(`/ficha/${id}?desde=liga`);
    else router.push("/(acceso)/entrar");
  };

  const formatoHora = (iso: string) =>
    new Date(iso).toLocaleTimeString(locale === "en" ? "en-US" : "es-ES", { hour: "2-digit", minute: "2-digit" });

  const derecha = dentro ? (
    <Campana sinLeer={sinLeer.data ?? 0} alPulsar={() => router.push("/avisos")} />
  ) : Platform.OS === "ios" && isLiquidGlassAvailable() ? (
    <GlassView style={styles.entrarVidrio} glassEffectStyle="regular" isInteractive>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/(acceso)/entrar")}
        hitSlop={6}
        style={styles.entrarInterior}
      >
        <Text style={[styles.entrarTexto, { color: color.accent }]}>{t("auth_entrar")}</Text>
      </Pressable>
    </GlassView>
  ) : (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push("/(acceso)/entrar")}
      hitSlop={6}
      style={({ pressed }) => [styles.entrarCaja, { backgroundColor: color.surface2, opacity: pressed ? 0.7 : 1 }]}
    >
      <Text style={[styles.entrarTexto, { color: color.accent }]}>{t("auth_entrar")}</Text>
    </Pressable>
  );

  return (
    <PaginaNivel
      titulo={t("common_liga")}
      sello
      subtitulo={subtitulo}
      derecha={derecha}
    >
      {jornadasTarjeta.length > 0 && <TarjetaJornadas jornadas={jornadasTarjeta} sp={spSemana} locale={locale} />}

      <Segmento
        opciones={[{ valor: "semana", texto: t("league_este_mes") }, { valor: "clasificacion", texto: t("league_clasificacion") }]}
        valor={vista}
        alElegir={(v: Vista) => setVista(v)}
      />

      {vista === "semana" ? (
        semana.isPending ? <Esqueletos /> :
        semana.isError || !semana.data ? <Error alReintentar={() => semana.refetch()} /> :
        semana.data.filas.length === 0 ? <Vacio titulo={t("league_sin_jornada_titulo")} texto={t("league_sin_jornada_texto")} /> :
        !semana.data.filas.some((f) => f.rentabilidad !== null && f.rentabilidad !== undefined) ? (
          <View style={[styles.aviso, { backgroundColor: color.surface, borderRadius: medidas.radiusCard }]}>
            <Text style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("league_jornada_sin_cierres")}</Text>
          </View>
        ) :
        <View>
          <CabeceraLista
            izquierda={spSemana != null ? t("app_mias_semana_sp", { sp: signo(Number(spSemana), 1, locale) }) : t("league_este_mes")}
            derecha={t(ETIQUETA_DATO[datoSemana])}
            alPulsarDerecha={ciclarSemana}
          />
          {semana.data.filas.map((fila, indice) => {
            const dif = fila.dif_sp === null || fila.dif_sp === undefined ? null : Number(fila.dif_sp);
            const rent = fila.rentabilidad === null || fila.rentabilidad === undefined ? null : Number(fila.rentabilidad);
            const clase = dif === null ? "fl" : claseSigno(dif);
            const tono = TONO[clase];
            const textoPildora = datoSemana === "rent"
              ? (rent === null ? "-" : porcentaje(rent, 1, locale))
              : (dif === null ? "-" : signo(dif, 1, locale));
            return (
              <FilaRanking
                key={fila.equipo.id ?? fila.equipo.nombre}
                primera={indice === 0}
                posicion={indice + 1}
                escudo={<Escudo nombre={fila.equipo.nombre} valor={escudoDeApi(fila.equipo.escudo)} casa={fila.equipo.casa} baldosa tamano={32} />}
                nombre={fila.equipo.nombre}
                grafica={<Sparkline valores={fila.serie} ancho={58} alto={28} tono={tono} />}
                pildora={{ texto: textoPildora, tono }}
                alPulsarPildora={ciclarSemana}
                alPulsar={() => abrirEstrategia(fila.equipo.id)}
              />
            );
          })}
          {semana.data.provisional && semana.data.hasta ? (
            <Pie>
              {semana.data.en_vivo
                ? t("league_cotizaciones_provisionales")
                : t("league_ultimo_cierre", { date: fecha(semana.data.hasta, new Date(), locale) })}
              {semana.data.actualizado ? t("league_consultado_a", { time: formatoHora(semana.data.actualizado) }) : ""}
              {t("league_actualiza_y_cierre")}
            </Pie>
          ) : null}
        </View>
      ) : (
        clasificacion.isPending ? <Esqueletos /> :
        clasificacion.isError || !clasificacion.data ? <Error alReintentar={() => clasificacion.refetch()} /> :
        clasificacion.data.filas.length === 0 ? <Vacio titulo={t("league_sin_clasificacion")} texto={t("league_clasificacion_vacia_sin_apuntadas")} /> :
        <View>
          <CabeceraLista
            izquierda={
              clasificacion.data.sp_temporada != null
                ? `${t("league_lista_temporada")} · S&P ${porcentaje(Number(clasificacion.data.sp_temporada), 1, locale)}`
                : t("league_lista_temporada")
            }
            derecha={t(ETIQUETA_DATO[datoTabla])}
            alPulsarDerecha={ciclarTabla}
          />
          {clasificacion.data.filas.map((fila, indice) => {
            const dif = fila.acumulado ? Number(fila.acumulado.diferencia_pp) : Number(fila.dif_sp ?? 0);
            const rent = fila.acumulado ? Number(fila.acumulado.rentabilidad) : null;
            const tono = TONO[claseSigno(dif)];
            const textoPildora = datoTabla === "pts"
              ? String(fila.puntos)
              : datoTabla === "rent"
                ? (rent === null ? "-" : porcentaje(rent, 1, locale))
                : signo(dif, 1, locale);
            return (
              <FilaRanking
                key={fila.equipo.id ?? fila.equipo.nombre}
                primera={indice === 0}
                posicion={fila.posicion ?? indice + 1}
                escudo={<Escudo nombre={fila.equipo.nombre} valor={escudoDeApi(fila.equipo.escudo)} casa={fila.equipo.casa} baldosa tamano={32} />}
                nombre={fila.equipo.nombre}
                grafica={<Sparkline valores={fila.serie ?? []} ancho={58} alto={28} tono={tono} />}
                pildora={{ texto: textoPildora, tono: datoTabla === "pts" ? "neutro" : tono }}
                alPulsarPildora={ciclarTabla}
                alPulsar={() => abrirEstrategia(fila.equipo.id)}
              />
            );
          })}
        </View>
      )}
    </PaginaNivel>
  );
}

function Esqueletos() {
  return (
    <View style={{ gap: 12, paddingVertical: 8 }}>
      <Esqueleto alto={56} ancho="100%" />
      <Esqueleto alto={56} ancho="100%" />
      <Esqueleto alto={56} ancho="100%" />
      <Esqueleto alto={56} ancho="100%" />
    </View>
  );
}

function Error({ alReintentar }: { alReintentar: () => void }) {
  const t = useTranslations();
  return (
    <View style={{ gap: 12 }}>
      <Vacio titulo={t("league_error_clasificacion")} />
      <Boton texto={t("system_error_reintentar")} onPress={alReintentar} />
    </View>
  );
}

const styles = StyleSheet.create({
  aviso: { padding: 16 },
  entrarVidrio: { height: 38, borderRadius: 19 },
  entrarInterior: { flex: 1, paddingHorizontal: 14, alignItems: "center", justifyContent: "center" },
  entrarCaja: { height: 38, borderRadius: 19, paddingHorizontal: 14, alignItems: "center", justifyContent: "center" },
  entrarTexto: { fontSize: 15, fontWeight: "600" },
});
