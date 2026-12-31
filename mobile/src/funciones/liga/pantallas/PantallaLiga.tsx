import { useEffect, useMemo, useState } from "react";
import { RefreshControl, StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useLocalSearchParams, useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { claseSigno, fecha, jornadaEmpezada, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { PaginaNivel } from "@/compartido/ui/PaginaNivel";
import { Sparkline } from "@/compartido/ui/Sparkline";
import { Escudo } from "@/compartido/ui/Escudo";
import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import type { Tono } from "@/compartido/ui/Pildora";
import type { AccionCabecera } from "@/compartido/ui/accionCabecera";
import { useListaReordenada } from "@/compartido/ui/ListaReordenada";
import { Pie } from "@/compartido/ui/Pie";
import { Segmento } from "@/compartido/ui/Segmento";
import { Vacio } from "@/compartido/ui/Vacio";
import { Boton } from "@/compartido/ui/Boton";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useAvisosSinLeer, usePortada, useResultadosYo, useYo } from "@/compartido/liga/datos";
import { CabeceraRanking, FilaLiga } from "../componentes/FilaLiga";
import { TarjetaJornadas } from "../componentes/TarjetaJornadas";
import { useJornadasCerradas, type Signo, type VistaJornada } from "../consultas/jornadas";
import { useClasificacion, useJornada } from "../consultas/publico";

type Vista = "semana" | "clasificacion";
type DatoSemana = "vs" | "rent";
type DatoTabla = "vs" | "rent";

const DATOS_SEMANA: readonly DatoSemana[] = ["rent", "vs"];
const DATOS_TABLA: readonly DatoTabla[] = ["rent", "vs"];
const ETIQUETA_DATO: Record<DatoTabla, string> = { vs: "league_modo_vs", rent: "league_orden_rentabilidad" };
const TONO: Record<"up" | "dn" | "fl", Tono> = { up: "bien", dn: "mal", fl: "neutro" };

/** Pantalla de Liga (R01-R03): jornadas, esta semana y clasificación de temporada. */

// La píldora se pinta por el signo de la cifra que enseña; la curva sigue frente al S&P.
const tonoCifra = (n: number | null) => (n === null ? "neutro" : TONO[claseSigno(n)]);
export function PantallaLiga() {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  // La vista puede llegar por la URL (desde un aviso de clasificación): al montar y si cambia.
  const { vista: vistaParam } = useLocalSearchParams<{ vista?: string }>();
  const [vista, setVista] = useState<Vista>(() => (vistaParam === "tabla" ? "clasificacion" : "semana"));
  const [vistaParamPrevio, setVistaParamPrevio] = useState(vistaParam);
  if (vistaParam !== vistaParamPrevio) {
    setVistaParamPrevio(vistaParam);
    if (vistaParam === "tabla") setVista("clasificacion");
    else if (vistaParam === "semana") setVista("semana");
  }
  const [datoSemana, setDatoSemana] = usePreferencia<DatoSemana>("ranking.semana", "rent", DATOS_SEMANA);
  const [datoTabla, setDatoTabla] = usePreferencia<DatoTabla>("ranking.tabla", "rent", DATOS_TABLA);
  const [refrescando, setRefrescando] = useState(false);
  const reorden = useListaReordenada();

  const sesion = useSesion();
  const dentro = sesion.estado === "dentro";
  const portada = usePortada();
  const yo = useYo(dentro);
  const resultadosYo = useResultadosYo(dentro);
  const sinLeer = useAvisosSinLeer(dentro);
  const enJuego = portada.data?.en_juego;
  // Reloj por minuto alineado al cambio de minuto: quien deja la pantalla abierta se
  // entera de la apertura de las 9:30 sin recargar (misma regla compartida que la web).
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => {
    let intervalo: ReturnType<typeof setInterval> | undefined;
    const hastaMinuto = 60_000 - (Date.now() % 60_000);
    const temporizador = setTimeout(() => {
      setAhora(new Date());
      intervalo = setInterval(() => setAhora(new Date()), 60_000);
    }, hastaMinuto);
    return () => {
      clearTimeout(temporizador);
      if (intervalo) clearInterval(intervalo);
    };
  }, []);
  const empezada = enJuego ? jornadaEmpezada(enJuego.dia_inicio, ahora) : false;
  const jornadaId = empezada ? enJuego?.id : portada.data?.ultima_cerrada?.jornada.id;
  const semana = useJornada(jornadaId);
  // La columna de la tarjeta usa el detalle de la jornada en juego, no el de la cerrada
  // que se enseña en «Esta semana» mientras la formada no empieza (misma clave si empezó).
  const detalleEnJuego = useJornada(!empezada && enJuego ? enJuego.id : undefined);
  const fuenteTarjeta = empezada ? semana.data : detalleEnJuego.data;
  const clasificacion = useClasificacion();
  const cerradas = useJornadasCerradas(9);

  const idsMias = useMemo(
    () => new Set((resultadosYo.data?.estrategias ?? []).map((e) => e.id)),
    [resultadosYo.data],
  );
  const aliasPropio = yo.data?.alias ?? null;
  const esTuya = (id: string | null | undefined, autor: string | null | undefined) =>
    Boolean((id && idsMias.has(id)) || (aliasPropio && autor && autor === aliasPropio));

  const mismaTemporada = !portada.data?.temporada || enJuego?.temporada_id == null
    || enJuego.temporada_id === portada.data?.temporada.id;
  const jornadasTarjeta = useMemo<VistaJornada[]>(() => {
    const lista = [...(cerradas.data ?? [])].filter((j) => j.id !== enJuego?.id);
    if (enJuego && fuenteTarjeta && mismaTemporada) {
      const filas = fuenteTarjeta.filas;
      const signos: Signo[] = filas.map((f) => {
        if (f.dif_sp === null || f.dif_sp === undefined) return "0";
        const dif = Number(f.dif_sp);
        return dif > 0 ? "+" : dif < 0 ? "-" : "0";
      });
      const sp = fuenteTarjeta.jornada.sp_rentabilidad == null ? null : Number(fuenteTarjeta.jornada.sp_rentabilidad);
      lista.push({ id: enJuego.id, numero: enJuego.numero, enJuego: empezada, pendiente: !empezada, diaInicio: enJuego.dia_inicio, signos, ganan: signos.filter((x) => x === "+").length, total: filas.length, sp });
    }
    return lista.slice(-10);
  }, [cerradas.data, enJuego, fuenteTarjeta, empezada, mismaTemporada]);

  const numero = empezada
    ? portada.data?.en_juego?.numero
    : portada.data?.ultima_cerrada?.jornada.numero ?? portada.data?.en_juego?.numero;
  const total = portada.data?.temporada?.n_jornadas;
  const subtitulo = numero !== undefined && total !== undefined
    ? t("league_jornada_de", { round: numero, total })
    : undefined;

  const spSemana = semana.data?.jornada.sp_rentabilidad;
  const ciclarSemana = () => { hapticaSeleccion(); setDatoSemana(datoSemana === "vs" ? "rent" : "vs"); };
  const ciclarTabla = () => {
    hapticaSeleccion();
    setDatoTabla(DATOS_TABLA[(DATOS_TABLA.indexOf(datoTabla) + 1) % DATOS_TABLA.length] ?? "rent");
  };

  const abrirEstrategia = (id: string | null | undefined) => {
    if (id) router.push(`/ficha/${id}?desde=liga`);
    else router.push("/(acceso)/entrar");
  };

  const formatoHora = (iso: string) =>
    new Date(iso).toLocaleTimeString(locale === "en" ? "en-US" : "es-ES", { hour: "2-digit", minute: "2-digit" });

  const refrescar = async () => {
    setRefrescando(true);
    try {
      await Promise.all([portada.refetch(), semana.refetch(), clasificacion.refetch(), cerradas.refetch()]);
    } finally {
      setRefrescando(false);
    }
  };

  const accionesCabecera: AccionCabecera[] = dentro
    ? [{
        clave: "avisos",
        etiqueta: (sinLeer.data ?? 0) > 0 ? t("app_avisos_sin_leer", { count: sinLeer.data ?? 0 }) : t("app_avisos"),
        sf: "bell",
        aviso: (sinLeer.data ?? 0) > 0,
        onPress: () => router.push("/avisos"),
        icono: (tinta) => (
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9ZM10 20a2 2 0 0 0 4 0" fill="none" stroke={tinta} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        ),
      }]
    : [{
        clave: "entrar",
        etiqueta: t("auth_entrar"),
        sf: "person.circle",
        texto: true,
        onPress: () => router.push("/(acceso)/entrar"),
        icono: () => null,
      }];

  // Dorado solo para un primero único por encima de cero: en empate (a cero también) no hay ganador.
  const rentsSemana = (semana.data?.filas ?? []).flatMap((f) => (f.rentabilidad == null ? [] : [Number(f.rentabilidad)]));
  const maxSemana = rentsSemana.length ? Math.max(...rentsSemana) : null;
  const cuentaMaxSemana = maxSemana === null ? 0 : rentsSemana.filter((r) => r === maxSemana).length;
  const rentsTabla = (clasificacion.data?.filas ?? []).flatMap((f) =>
    (f.acumulado?.rentabilidad == null ? [] : [Number(f.acumulado.rentabilidad)]));
  const maxTabla = rentsTabla.length ? Math.max(...rentsTabla) : null;
  const cuentaMaxTabla = maxTabla === null ? 0 : rentsTabla.filter((r) => r === maxTabla).length;

  const pieSemana = (() => {
    if (!semana.data) return null;
    if (semana.data.en_vivo) {
      return semana.data.actualizado
        ? t("app_liga_pie_vivo_hora", { hora: formatoHora(semana.data.actualizado) })
        : t("app_liga_pie_vivo");
    }
    if (semana.data.hasta) {
      return t("app_liga_pie_cierre", { fecha: fecha(semana.data.hasta, new Date(), locale) });
    }
    return null;
  })();

  return (
    <PaginaNivel
      titulo={t("common_liga")}
      sello
      subtitulo={subtitulo}
      acciones={accionesCabecera}
      refreshControl={<RefreshControl refreshing={refrescando} onRefresh={refrescar} tintColor={color.accent} />}
    >
      {jornadasTarjeta.length > 0 && <TarjetaJornadas jornadas={jornadasTarjeta} locale={locale} />}

      <Segmento
        opciones={[
          { valor: "semana", texto: t("league_este_mes") },
          { valor: "clasificacion", texto: t("league_clasificacion") },
        ]}
        valor={vista}
        alElegir={(v: Vista) => {
          // Solo este cambio reordena; ciclar la métrica conserva el orden y solo cambia la cifra.
          if (v !== vista) {
            reorden.alCambiarVista();
            setVista(v);
          }
        }}
      />

      {vista === "semana" ? (
        portada.isPending || (jornadaId !== undefined && semana.isPending) ? <Esqueletos /> :
        portada.isError || semana.isError ? <Error alReintentar={refrescar} /> :
        !semana.data || semana.data.filas.length === 0 ? (
          <Vacio titulo={t("league_sin_jornada_titulo")} texto={t("league_sin_jornada_texto")} />
        ) :
        !semana.data.filas.some((f) => f.rentabilidad !== null && f.rentabilidad !== undefined) ? (
          <View style={[styles.aviso, { backgroundColor: color.surface, borderRadius: medidas.radiusCard }]}>
            <Text style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20 }}>
              {t("league_jornada_sin_cierres")}
            </Text>
          </View>
        ) : (
          <View>
            <CabeceraRanking
              izquierda={
                spSemana != null
                  ? t("app_liga_semana_sp", { sp: signo(Number(spSemana), 1, locale) })
                  : t("league_este_mes")
              }
              derecha={t(ETIQUETA_DATO[datoSemana])}
              alPulsarDerecha={ciclarSemana}
            />
            {reorden.lista(semana.data.filas.map((fila, indice, todas) => {
              const dif = fila.dif_sp === null || fila.dif_sp === undefined ? null : Number(fila.dif_sp);
              const rent = fila.rentabilidad === null || fila.rentabilidad === undefined ? null : Number(fila.rentabilidad);
              const clase = dif === null ? "fl" : claseSigno(dif);
              const tono = TONO[clase];
              const textoPildora = datoSemana === "rent"
                ? (rent === null ? "-" : porcentaje(rent, 1, locale))
                : (dif === null ? "-" : signo(dif, 1, locale));
              const tuya = esTuya(fila.equipo.id, fila.equipo.autor);
              const anterior = indice > 0 ? todas[indice - 1] : null;
              const anteriorTuya = anterior ? esTuya(anterior.equipo.id, anterior.equipo.autor) : false;
              return {
                clave: fila.equipo.id ?? fila.equipo.nombre,
                nodo: (
                  <FilaLiga
                    sinBorde={indice === 0 || anteriorTuya}
                    tuya={tuya}
                    primero={indice === 0 && rent !== null && maxSemana !== null && maxSemana > 0
                      && cuentaMaxSemana === 1 && rent === maxSemana}
                    posicion={indice + 1}
                    escudo={<Escudo nombre={fila.equipo.nombre} valor={escudoDeApi(fila.equipo.escudo)} casa={fila.equipo.casa} baldosa tamano={34} />}
                    nombre={fila.equipo.nombre}
                    grafica={fila.serie.length >= 2 ? <Sparkline valores={fila.serie} ancho={58} alto={28} tono={tono} /> : undefined}
                    pildora={{ texto: textoPildora, tono: tonoCifra(datoSemana === "rent" ? rent : dif) }}
                    alPulsarPildora={ciclarSemana}
                    alPulsar={() => abrirEstrategia(fila.equipo.id)}
                  />
                ),
              };
            }))}
            {pieSemana ? <Pie>{pieSemana}</Pie> : null}
          </View>
        )
      ) : (
        clasificacion.isPending ? <Esqueletos /> :
        clasificacion.isError || !clasificacion.data ? <Error alReintentar={() => clasificacion.refetch()} /> :
        clasificacion.data.filas.length === 0 ? (
          <Vacio titulo={t("league_sin_clasificacion")} texto={t("league_clasificacion_vacia_sin_apuntadas")} />
        ) : (
          <View>
            <CabeceraRanking
              izquierda={
                clasificacion.data.sp_temporada != null
                  ? t("app_liga_temporada_sp", { sp: signo(Number(clasificacion.data.sp_temporada), 1, locale) })
                  : t("league_lista_temporada")
              }
              derecha={t(ETIQUETA_DATO[datoTabla])}
              alPulsarDerecha={ciclarTabla}
            />
            {reorden.lista(clasificacion.data.filas.map((fila, indice, todas) => {
              const dif = fila.acumulado ? Number(fila.acumulado.diferencia_pp) : Number(fila.dif_sp ?? 0);
              const rent = fila.acumulado ? Number(fila.acumulado.rentabilidad) : null;
              const tono = TONO[claseSigno(dif)];
              const textoPildora = datoTabla === "rent"
                ? (rent === null ? "-" : porcentaje(rent, 1, locale))
                : signo(dif, 1, locale);
              const tuya = esTuya(fila.equipo.id, fila.equipo.autor);
              const anterior = indice > 0 ? todas[indice - 1] : null;
              const anteriorTuya = anterior ? esTuya(anterior.equipo.id, anterior.equipo.autor) : false;
              const serie = fila.serie ?? [];
              return {
                clave: fila.equipo.id ?? fila.equipo.nombre,
                nodo: (
                  <FilaLiga
                    sinBorde={indice === 0 || anteriorTuya}
                    tuya={tuya}
                    primero={(fila.posicion ?? indice + 1) === 1 && rent !== null && maxTabla !== null
                      && maxTabla > 0 && cuentaMaxTabla === 1 && rent === maxTabla}
                    posicion={fila.posicion ?? indice + 1}
                    escudo={<Escudo nombre={fila.equipo.nombre} valor={escudoDeApi(fila.equipo.escudo)} casa={fila.equipo.casa} baldosa tamano={34} />}
                    nombre={fila.equipo.nombre}
                    grafica={serie.length >= 2 ? <Sparkline valores={serie} ancho={58} alto={28} tono={tono} /> : undefined}
                    pildora={{ texto: textoPildora, tono: tonoCifra(datoTabla === "rent" ? rent : dif) }}
                    alPulsarPildora={ciclarTabla}
                    alPulsar={() => abrirEstrategia(fila.equipo.id)}
                  />
                ),
              };
            }))}
          </View>
        )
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
});
