"use client";

// Pantalla «Liga» (maqueta v12): cabecera de la app, título grande, la semana en curso, la clasificación
// de la temporada y, solo para admin, la actividad. Datos reales y públicos (`/liga/publico/*`, D3: se
// ve sin cuenta). Sin temporada todavía (hoy: todos los campos de `/liga/publico/portada` son `null`) se
// enseña un estado vacío honesto en vez de inventar filas.

import { Suspense, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { Locale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { Actividad, BarraPestanas, CabeceraApp, Cargando, ErrorLiga, Vacio } from "../_ui";
import { useTituloEnCabecera } from "../_ui/useTituloEnCabecera";
import { guardarVolver } from "@/lib/liga/volver";
import { irAPagina } from "@/lib/navegar";
import {
  getActividad, type Actividad as DatosActividad, getClasificacion, getJornadaPublica, getJornadasRecientes, getPortada,
  type Clasificacion, type JornadaDetalle, type Portada, type SignosJornada,
} from "@/lib/liga/api";
import { TarjetaJornadas, type Signo, type VistaJornadaTarjeta } from "./TarjetaJornadas";
import { fecha } from "@vennett/liga-dominio";
import { useSesion } from "../_sesion/SesionContext";
import { useCache } from "@/lib/liga/cache";
import { anioDeLiga } from "@/lib/liga/anio";
import { useAhora } from "@/lib/reloj";
import { SegmentoLiga, type OpcionSegmentoLiga } from "./SegmentoLiga";
import { useGomaEscritorio } from "../_ui/gomaEscritorio";
import { ListaClasificacion } from "./ListaClasificacion";
import { EsqueletoRanking } from "./ListaRanking";
import { VistaJornada } from "./VistaJornada";
import "../_ui/grupos.css";
import "../_ui/paginas.css";

type Vista = "semana" | "tabla" | "actividad";

const horaLocal = (iso: string, locale: Locale) =>
  new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });


/** Quién juega ahora o está apuntado: la clasificación de la temporada solo suma jornadas
 *  cerradas, así que no sirve para contar a los que están jugando este mes. */
function resumenJuego(p: Portada, t: (key: string, values?: Record<string, number | string>) => string): string {
  const jugando = p.inscritas_en_juego ?? 0, apuntadas = p.apuntadas ?? 0;
  if (p.en_juego) return t("league_resumen_jugando", { count: jugando });
  if (apuntadas > 0) {
    return p.proxima
      ? t("league_resumen_apuntadas_con_jornada", { count: apuntadas, round: p.proxima.numero, total: p.temporada!.n_jornadas })
      : t("league_resumen_apuntadas", { count: apuntadas });
  }
  return t("league_resumen_sin_apuntadas");
}

/** Lo que se enseña en «Esta semana» mientras no hay jornada formada: que ya viene, o que ya cerró la
 *  inscripción y solo falta formarla (se forma sola el primer día de bolsa, tras el corte y antes de abrir el mercado). */
function SinJornada({ portada }: { portada: Portada }) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const ahora = useAhora();
  const date = (value: string) => fecha(value, new Date(), locale);
  const p = portada.proxima;
  if (!p) {
    return (
      <Vacio titulo={t("league_sin_jornada_titulo")}
             texto={t("league_sin_jornada_texto")} />
    );
  }
  const cerrada = new Date(p.cierre_inscripcion).getTime() < ahora;
  return cerrada ? (
    <Vacio titulo={t("league_jornada_fijada_titulo", { round: p.numero, total: portada.temporada!.n_jornadas })}
           texto={t("league_jornada_fijada_texto")} />
  ) : (
    <Vacio titulo={t("league_jornada_proxima_titulo", { round: p.numero, total: portada.temporada!.n_jornadas, date: date(p.dia_inicio) })}
           texto={t("league_jornada_proxima_texto", { date: date(p.cierre_inscripcion), time: horaLocal(p.cierre_inscripcion, locale) })} />
  );
}

function textoSinClasificacion(p: Portada, t: (key: string, values?: Record<string, number | string>) => string, locale: Locale): string {
  if (p.en_juego) {
    return t("league_clasificacion_vacia_jugando");
  }
  const apuntadas = p.apuntadas ?? 0;
  if (apuntadas > 0) {
    const date = p.proxima ? ` ${fecha(p.proxima.dia_inicio, new Date(), locale)}` : "";
    return t("league_clasificacion_vacia_apuntadas", { count: apuntadas, date });
  }
  return t("league_clasificacion_vacia_sin_apuntadas");
}

export default function Liga() {
  return <Suspense fallback={<Cargando />}><LigaContenido /></Suspense>;
}

function LigaContenido() {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const router = useRouter();
  const parametros = useSearchParams();
  const { yo } = useSesion();
  const titulo = useRef<HTMLHeadingElement>(null);
  const [principal, setPrincipal] = useState<HTMLDivElement | null>(null);
  useGomaEscritorio(principal);
  useTituloEnCabecera(titulo);
  // La actividad es solo para el admin: a los demás, la pestaña no existe y la vista cae a «Esta semana».
  const admin = yo?.admin === true;
  const pedida = parametros.get("vista");
  const vista: Vista = pedida === "tabla" ? "tabla" : pedida === "actividad" && admin ? "actividad" : "semana";
  const setVista = (valor: Vista) => {
    const query = new URLSearchParams(parametros.toString());
    if (valor !== "semana") query.set("vista", valor); else query.delete("vista");
    router.replace(rutaEnIdioma(`/liga${query.size ? `?${query}` : ""}`, locale), { scroll: false });
  };

  // Caché compartida (`lib/liga/cache.ts`): al volver a «Liga» se pinta lo último bueno al
  // instante y se revalida en segundo plano, en vez de repetir el esqueleto (H1/M6 del informe).
  const { datos: portada, cargando: cargandoPortada, refrescar: refrescarPortada } =
    useCache<Portada | string>("portada", getPortada, 120000);
  const anio = anioDeLiga(typeof portada === "object" ? portada : null);
  const hayTemporada = typeof portada === "object" && !!portada && portada.temporada !== null;
  const { datos: clasificacion, refrescar: refrescarClasificacion } =
    useCache<Clasificacion | string>(
      vista === "tabla" && hayTemporada ? `clasificacion:${yo?.alias ?? ""}` : null,
      () => getClasificacion({ alias: yo?.alias }),
    );
  const temporadaId = typeof portada === "object" && portada ? portada.temporada?.id : undefined;
  const { datos: actividad, refrescar: refrescarActividad } = useCache<DatosActividad | string>(
    vista === "actividad" && temporadaId !== undefined ? `actividad:${temporadaId}` : null,
    () => getActividad({ temporada: temporadaId }),
  );
  const idEnJuego = typeof portada === "object" && portada ? portada.en_juego?.id ?? null : null;
  const { datos: jornada, refrescar: refrescarJornada } = useCache<JornadaDetalle | string>(
    vista === "semana" && idEnJuego != null ? `jornada:${idEnJuego}` : null,
    () => getJornadaPublica(idEnJuego as number),
    120000,
  );

  // «Cómo han ido las jornadas», como la app: las cerradas del servidor más la que está en juego.
  const { datos: recientes } = useCache<{ jornadas: SignosJornada[] } | string>(
    hayTemporada ? "jornadas-recientes" : null, () => getJornadasRecientes(9), 300000);
  const { datos: jornadaTarjeta } = useCache<JornadaDetalle | string>(
    idEnJuego != null ? `jornada:${idEnJuego}` : null, () => getJornadaPublica(idEnJuego as number), 120000);
  const jornadasTarjeta: VistaJornadaTarjeta[] = (() => {
    const lista: VistaJornadaTarjeta[] = (typeof recientes === "object" && recientes ? recientes.jornadas : [])
      .filter((j) => j.id !== idEnJuego)
      .map((j) => ({ ...j, enJuego: false, sp: j.sp == null ? null : Number(j.sp) }));
    const enJuego = typeof portada === "object" && portada ? portada.en_juego : null;
    if (enJuego && typeof jornadaTarjeta === "object" && jornadaTarjeta) {
      const signos: Signo[] = jornadaTarjeta.filas.map((f) => {
        if (f.dif_sp == null) return "0";
        const dif = Number(f.dif_sp);
        return dif > 0 ? "+" : dif < 0 ? "-" : "0";
      });
      const sp = jornadaTarjeta.jornada.sp_rentabilidad;
      lista.push({ id: enJuego.id, numero: enJuego.numero, enJuego: true, signos,
        ganan: signos.filter((s) => s === "+").length, total: signos.length, sp: sp == null ? null : Number(sp) });
    }
    return lista.slice(-10);
  })();

  const abrir = (id: string | null) => {
    if (id) guardarVolver(t("ficha_volver_liga"), `/liga${vista !== "semana" ? `?vista=${vista}` : ""}`, id);
    router.push(id ? `/ficha/${id}` : rutaEnIdioma(`/entrar?next=${encodeURIComponent("/liga")}`, locale));
  };

  if (cargandoPortada) {
    return (
      <main className="scroll liga-escritorio lv-pagina">
        <CabeceraApp anio={anio} tituloBarra={t("league_titulo")} />
        <h1 ref={titulo} className="lv-titulo">{t("league_titulo")}</h1>
        <p className="meta anio-escritorio">{anio}</p>
        <div style={{ marginTop: 20 }}><EsqueletoRanking filas={6} /></div>
        <BarraPestanas />
      </main>
    );
  }

  if (typeof portada === "string") {
    return (
      <main className="scroll liga-escritorio lv-pagina">
        <CabeceraApp anio={anio} tituloBarra={t("league_titulo")} />
        <h1 ref={titulo} className="lv-titulo">{t("league_titulo")}</h1>
        <p className="meta anio-escritorio">{anio}</p>
        <ErrorLiga titulo={t("league_error_portada")} mensaje={portada}
                   accion={{ texto: t("league_reintentar"), onClick: refrescarPortada }} />
        <BarraPestanas />
      </main>
    );
  }
  if (!portada) return null;

  const { temporada } = portada;
  const opciones: OpcionSegmentoLiga<Vista>[] = [
    { valor: "semana", etiqueta: t("league_este_mes") },
    { valor: "tabla", etiqueta: t("league_clasificacion") },
    ...(admin ? [{ valor: "actividad" as const, etiqueta: t("actividad_pestana") }] : []),
  ];
  return (
    <main className="scroll liga-escritorio lv-pagina">
      <CabeceraApp anio={anio} tituloBarra={t("league_titulo")} />
      <h1 ref={titulo} className="lv-titulo">{t("league_titulo")}</h1>
      <p className="meta anio-escritorio">{anio}</p>

      {temporada === null ? (
        <Vacio
          titulo={portada.proxima
            ? t("league_primera_jornada", { date: fecha(portada.proxima.dia_inicio, new Date(), locale) })
            : t("league_sin_inicio")}
          texto={t("league_sin_inicio_texto")}
          accion={yo
            ? { texto: t("league_crear_estrategia"), onClick: () => { irAPagina("/crear"); } }
            : { texto: t("league_entrar"), onClick: () => { irAPagina("/entrar?next=/crear"); } }}
        />
      ) : (
        <>
          <p className="lv-sub">
            {portada.en_juego
              ? t("league_jornada_de", { round: portada.en_juego.numero, total: temporada.n_jornadas })
              : portada.ultima_cerrada
                ? t("league_jornada_de", { round: portada.ultima_cerrada.jornada.numero, total: temporada.n_jornadas })
                : resumenJuego(portada, (key, values) => t(key, values))}
          </p>
          <div className={`lv-escritorio-grid${jornadasTarjeta.length > 0 ? " con-jornadas" : ""}`}>
            {jornadasTarjeta.length > 0 && (
              <aside className="lv-aside">
                <TarjetaJornadas jornadas={jornadasTarjeta} />
              </aside>
            )}
            <div className="lv-principal" ref={setPrincipal}>
              <SegmentoLiga etiquetaGrupo={t("league_vista_aria")} valor={vista} onChange={setVista} opciones={opciones} />

              {vista === "tabla" ? (
                clasificacion === undefined ? (
                  <div style={{ marginTop: 8 }}><EsqueletoRanking filas={6} /></div>
                ) : typeof clasificacion === "string" ? (
                  <ErrorLiga titulo={t("league_error_clasificacion")} mensaje={clasificacion}
                             accion={{ texto: t("league_reintentar"), onClick: refrescarClasificacion }} />
                ) : clasificacion.filas.length === 0 ? (
                  <Vacio titulo={t("league_sin_clasificacion")}
                         texto={textoSinClasificacion(portada, (key, values) => t(key, values), locale)}
                         accion={yo
                           ? { texto: t("league_crear_mia"), onClick: () => { irAPagina("/crear"); } }
                           : { texto: t("league_entrar"), onClick: () => { irAPagina("/entrar"); } }} />
                ) : (
                  <ListaClasificacion clasificacion={clasificacion} miAlias={yo?.alias ?? null} onAbrir={abrir} />
                )
              ) : vista === "actividad" ? (
                actividad === undefined ? <div style={{ marginTop: 20 }}><Cargando filas={4} /></div>
                  : typeof actividad === "string" ? (
                    <ErrorLiga titulo={t("actividad_error")} mensaje={actividad}
                               accion={{ texto: t("league_reintentar"), onClick: refrescarActividad }} />
                  ) : <Actividad items={actividad.items} />
              ) : jornada === undefined ? (
                portada.en_juego ? <div style={{ marginTop: 20 }}><EsqueletoRanking filas={6} /></div>
                  : (
                    <SinJornada portada={portada} />
                  )
              ) : typeof jornada === "string" ? (
                <ErrorLiga titulo={t("league_error_mes")} mensaje={jornada}
                           accion={{ texto: t("league_reintentar"), onClick: refrescarJornada }} />
              ) : (
                <VistaJornada detalle={jornada} miAlias={yo?.alias ?? null} onAbrir={abrir} />
              )}
            </div>
          </div>
        </>
      )}

      <BarraPestanas />
    </main>
  );
}
