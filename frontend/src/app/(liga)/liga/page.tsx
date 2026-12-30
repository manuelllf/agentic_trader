"use client";

// Pantalla «Liga» (maqueta v12): cabecera de la app, título grande, la semana en curso, la clasificación
// de la temporada y, solo para admin, la actividad. Datos reales y públicos (`/liga/publico/*`, D3: se
// ve sin cuenta). Sin temporada todavía (hoy: todos los campos de `/liga/publico/portada` son `null`) se
// enseña un estado vacío honesto en vez de inventar filas.

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { Locale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { Actividad, BarraPestanas, CabeceraApp, Cargando, ErrorLiga, Vacio } from "../_ui";
import { useLlegada } from "../_ui/Esqueleto";
import { claseRetorno } from "../_ui/claseRetorno";
import { useTituloEnCabecera } from "../_ui/useTituloEnCabecera";
import { useMedia } from "../_ui/useMedia";
import dynamic from "next/dynamic";
import { guardarVolver } from "@/lib/liga/volver";
import { irAPagina } from "@/lib/navegar";
import {
  clasificacionConPropias, getActividad, type Actividad as DatosActividad, getClasificacion, getJornadaPublica, getJornadasRecientes, getPortada,
  type Clasificacion, type JornadaDetalle, type Portada, type SignosJornada,
} from "@/lib/liga/api";
import { claveSemilla, precargarFichasEnIdle, type SemillaFicha } from "@/lib/liga/ficha";
import { EsqueletoTarjetaJornadas, TarjetaJornadas, type Signo, type VistaJornadaTarjeta } from "./TarjetaJornadas";
import { fecha, jornadaEmpezada, porcentaje } from "@vennett/liga-dominio";
import { useSesion } from "../_sesion/SesionContext";
import { precargar, useCache, useCacheLectura } from "@/lib/liga/cache";
import { misEstrategias } from "@/lib/liga/api";
import { getResumenSeguimiento } from "../mias/seguimientoApi";
import { anioDeLiga } from "@/lib/liga/anio";
import { useAhora } from "@/lib/reloj";
import { SegmentoLiga, type OpcionSegmentoLiga } from "./SegmentoLiga";
import { useGomaEscritorio } from "../_ui/gomaEscritorio";
import {
  cabeceraDeClasificacion, entradasDeClasificacion, textosHuecosClasificacion,
} from "./ListaClasificacion";
import { EsqueletoRanking, ListaRanking } from "./ListaRanking";
import { cabeceraDeJornada, entradasDeJornada, pieDeJornada, semanaVisible } from "./VistaJornada";
import "../_ui/grupos.css";
import "../_ui/paginas.css";

const FichaContenido = dynamic(
  () => import(/* webpackPrefetch: true */ "../ficha/[id]/FichaContenido").then((m) => m.FichaContenido),
  { ssr: false },
);

// Encabezado de la columna con la semilla: pinta al instante mientras el paquete completo llega.
import { FichaColumnaSemilla } from "./FichaColumnaSemilla";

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
  const { yo, estado } = useSesion();
  const ahora = useAhora();
  const titulo = useRef<HTMLElement | null>(null);
  const [principal, setPrincipal] = useState<HTMLDivElement | null>(null);
  const [jornadaElegida, setJornadaElegida] = useState<number | null>(null);
  useGomaEscritorio(principal);
  useTituloEnCabecera(titulo);
  // La actividad es solo para el admin: a los demás, la pestaña no existe y la vista cae a «Esta semana».
  const admin = yo?.admin === true;
  const pedida = parametros.get("vista");
  const vista: Vista = pedida === "tabla" ? "tabla" : pedida === "actividad" && admin ? "actividad" : "semana";
  const escritorio = useMedia("(min-width: 1024px)");
  const fichaParam = parametros.get("ficha");
  const [saliendo, setSaliendo] = useState<string | null>(null);
  const fichaMostrada = fichaParam ?? saliendo;
  const fichaEnSalida = saliendo !== null && fichaMostrada === saliendo;
  const dosColumnas = escritorio && fichaMostrada !== null && vista !== "actividad" && estado === "dentro";
  const semillaColumna = useCacheLectura<SemillaFicha>(fichaMostrada ? claveSemilla(fichaMostrada) : null);
  const [pesadaLista, setPesadaLista] = useState(false);
  const [fichaPesadaPrevia, setFichaPesadaPrevia] = useState<string | null>(null);
  if ((fichaMostrada ?? null) !== fichaPesadaPrevia) {
    setFichaPesadaPrevia(fichaMostrada ?? null);
    if (pesadaLista) setPesadaLista(false);
  }
  const alCargarPesada = useCallback(() => setPesadaLista(true), []);
  const ancha = escritorio && fichaParam === null && saliendo === null && vista !== "actividad";
  const setVista = (valor: Vista) => {
    const query = new URLSearchParams(parametros.toString());
    if (valor !== "semana") query.set("vista", valor); else query.delete("vista");
    router.replace(rutaEnIdioma(`/liga${query.size ? `?${query}` : ""}`, locale), { scroll: false });
  };

  // Caché compartida (`lib/liga/cache.ts`): al volver a «Liga» se pinta lo último bueno al
  // instante y se revalida en segundo plano, en vez de repetir el esqueleto (H1/M6 del informe).
  const { datos: portada, cargando: cargandoPortada, refrescar: refrescarPortada } =
    useCache<Portada | string>("portada", getPortada, 120000);
  const fundeLiga = useLlegada(cargandoPortada);
  const anio = anioDeLiga(typeof portada === "object" ? portada : null);
  // La tabla pública nunca espera a la sesión ni a «yo»: hay dos lecturas vivas a la vez.
  // (a) La pública (`clasificacion:`), suscrita desde el montaje y nunca mezclada con la
  // del alias, salvo que la del alias ya estuviera en caché al montar (entonces la única
  // que hace falta es esa). (b) La del alias, solo cuando el alias se sabe. Lo que se
  // enseña es una elección simple: la del alias si es buena; si no, la pública si es
  // buena; si ninguna lo es, el esqueleto o el error vienen de la pública (en el caso
  // exceptuado, de la del alias). Así, cualquier orden de llegada pinta en cuanto llega
  // la primera tabla y nunca vuelve al esqueleto ni al error con una tabla en pantalla.
  // La caché de «yo» solo manda si la sesión no dice «fuera»: tras salir, aunque la caché
  // siga ahí sin INITIAL_SESSION, el alias anterior no se enseña ni se pide.
  const yoEnCache = useCacheLectura<{ alias?: string }>("yo");
  const alias = estado === "fuera" ? null : (yo?.alias ?? yoEnCache?.alias ?? null);
  const [aliasAlMontar] = useState(alias);
  const clasificacionAliasEnCache = useCacheLectura<Clasificacion>(
    aliasAlMontar ? `clasificacion:${aliasAlMontar}` : null);
  const [sinPublicaEnMontaje] = useState(
    () => aliasAlMontar != null && clasificacionAliasEnCache != null);
  const suprimirPublica = sinPublicaEnMontaje && aliasAlMontar != null && alias === aliasAlMontar;
  // Solo lo que se enseña se revalida al volver a la pestaña: la lectura oculta recibe una
  // frescura enorme (su primera petición, sin dato todavía, sale igual).
  const [mostrada, setMostrada] = useState<"publica" | "alias">("publica");
  const FRESCURA_OCULTA = 366 * 24 * 3600 * 1000;
  const { datos: datosPublica, refrescar: refrescarPublica } =
    useCache<Clasificacion | string>(
      suprimirPublica ? null : "clasificacion:",
      () => getClasificacion({ propias: true }),
      0,
      mostrada === "publica" ? 0 : FRESCURA_OCULTA,
    );
  const publicaBuenaPrevia: Clasificacion | null =
    typeof datosPublica === "object" && datosPublica ? datosPublica : null;
  // Con una sola petición basta si el servidor ya trae las filas propias; si no, se pide por alias detrás.
  const propiasHonradas = publicaBuenaPrevia ? clasificacionConPropias(publicaBuenaPrevia) : false;
  const [ultimaPublica, setUltimaPublica] = useState<Clasificacion | null>(null);
  const [ultimaAlias, setUltimaAlias] = useState<{ alias: string; tabla: Clasificacion } | null>(null);
  const aliasEnCache = useCacheLectura<Clasificacion>(alias ? `clasificacion:${alias}` : null);
  // La lectura del alias espera a saber si la primera ya trae lo propio, salvo que su tabla ya esté en caché.
  const puertaAlias = !!alias && !propiasHonradas
    && (datosPublica !== undefined || !!aliasEnCache || ultimaAlias?.alias === alias);
  const { datos: datosAlias, refrescar: refrescarAlias } =
    useCache<Clasificacion | string>(
      puertaAlias ? `clasificacion:${alias}` : null,
      () => getClasificacion({ alias: alias as string }),
      0,
      mostrada === "alias" ? 0 : FRESCURA_OCULTA,
    );
  const publicaBuena: Clasificacion | null =
    typeof datosPublica === "object" && datosPublica ? datosPublica : null;
  const aliasBuena: Clasificacion | null =
    alias && typeof datosAlias === "object" && datosAlias ? datosAlias : null;
  // La última tabla buena de cada lectura se queda en pantalla hasta que una buena la
  // sustituye: un refresco fallido (al volver a la pestaña) no la cambia por el error, y la
  // pantalla de error solo existe si nunca hubo tabla. La del alias se olvida al salir o al
  // cambiar de cuenta (alias distinto o ninguno).
  if (publicaBuena && publicaBuena !== ultimaPublica) setUltimaPublica(publicaBuena);
  if (alias && aliasBuena && (ultimaAlias?.alias !== alias || ultimaAlias.tabla !== aliasBuena)) {
    setUltimaAlias({ alias, tabla: aliasBuena });
  }
  if (!alias && ultimaAlias) setUltimaAlias(null);
  const ultimaAliasBuena: Clasificacion | null =
    alias && ultimaAlias?.alias === alias ? ultimaAlias.tabla : null;
  const tablaVisible: Clasificacion | null =
    aliasBuena ?? ultimaAliasBuena ?? publicaBuena ?? ultimaPublica;
  const siguienteMostrada = aliasBuena ?? ultimaAliasBuena ? "alias" : "publica";
  if (siguienteMostrada !== mostrada) setMostrada(siguienteMostrada);
  // Sin tabla en pantalla, el error y Reintentar van contra la lectura que manda enseñar
  // el error: la pública, o la del alias en el caso exceptuado (sin pública suscrita).
  const errorPublica = !tablaVisible && typeof datosPublica === "string" ? datosPublica : null;
  const errorAlias = !tablaVisible && !errorPublica && suprimirPublica
    && typeof datosAlias === "string" ? datosAlias : null;
  const errorVisible = errorPublica ?? errorAlias;
  const refrescarVisible = errorPublica ? refrescarPublica : refrescarAlias;
  const temporadaId = typeof portada === "object" && portada ? portada.temporada?.id : undefined;
  const { datos: actividad, refrescar: refrescarActividad } = useCache<DatosActividad | string>(
    vista === "actividad" && temporadaId !== undefined ? `actividad:${temporadaId}` : null,
    () => getActividad({ temporada: temporadaId }),
  );
  const idEnJuego = typeof portada === "object" && portada ? portada.en_juego?.id ?? null : null;
  // Si la portada ya trae el detalle de la jornada en juego no hace falta pedirlo aparte.
  const detallePortada = typeof portada === "object" && portada ? portada.jornada_en_juego ?? undefined : undefined;
  const { datos: jornada, refrescar: refrescarJornada } = useCache<JornadaDetalle | string>(
    !detallePortada && idEnJuego != null ? `jornada:${idEnJuego}` : null,
    () => getJornadaPublica(idEnJuego as number),
    120000,
  );
  const detalleEnJuego: JornadaDetalle | string | undefined = detallePortada ?? jornada;

  // «Cómo han ido las jornadas», como la app: las cerradas del servidor más la que está en juego.
  const { datos: recientes } = useCache<{ jornadas: SignosJornada[] } | string>(
    "jornadas-recientes", () => getJornadasRecientes(9), 300000);
  const jornadasTarjeta: VistaJornadaTarjeta[] = (() => {
    const lista: VistaJornadaTarjeta[] = (typeof recientes === "object" && recientes ? recientes.jornadas : [])
      .filter((j) => j.id !== idEnJuego)
      .map((j) => ({ ...j, enJuego: false, sp: j.sp == null ? null : Number(j.sp) }));
    const enJuego = typeof portada === "object" && portada ? portada.en_juego : null;
    if (enJuego && typeof detalleEnJuego === "object" && detalleEnJuego) {
      const signos: Signo[] = detalleEnJuego.filas.map((f) => {
        if (f.dif_sp == null) return "0";
        const dif = Number(f.dif_sp);
        return dif > 0 ? "+" : dif < 0 ? "-" : "0";
      });
      const sp = detalleEnJuego.jornada.sp_rentabilidad;
      const empezada = jornadaEmpezada(enJuego.dia_inicio, new Date(ahora));
      lista.push({ id: enJuego.id, numero: enJuego.numero, enJuego: empezada, pendiente: !empezada,
        diaInicio: enJuego.dia_inicio, signos,
        ganan: signos.filter((s) => s === "+").length, total: signos.length, sp: sp == null ? null : Number(sp) });
    }
    return lista.sort((a, b) => a.numero - b.numero).slice(-10);
  })();
  // Con sesión, la cabecera enseña la cifra compacta de la jornada elegida al subir el resumen; sin sesión, el título de siempre.
  const selCabecera = jornadasTarjeta.find((j) => j.id === jornadaElegida)
    ?? jornadasTarjeta.find((j) => j.enJuego) ?? jornadasTarjeta[jornadasTarjeta.length - 1];
  const tituloBarra = estado === "dentro" && selCabecera && !selCabecera.pendiente && selCabecera.sp !== null
    ? porcentaje(selCabecera.sp, 1, locale) : t("league_titulo");
  const spCabecera = estado === "dentro" && selCabecera && !selCabecera.pendiente && selCabecera.sp !== null
    ? selCabecera.sp : null;
  const cifraBarra = spCabecera !== null ? porcentaje(spCabecera, 1, locale) : null;
  const tonoCrudo = claseRetorno(spCabecera, 1);
  const cifraBarraTono = spCabecera === null ? undefined : (tonoCrudo || "neutro");
  // Las primeras filas visibles se precargan en idle: abrir una ficha pinta al instante.
  useEffect(() => {
    const candidatas: SemillaFicha[] = [];
    const empujar = (s: SemillaFicha) => { if (candidatas.length < 3) candidatas.push(s); };
    if (vista === "tabla" && tablaVisible) {
      for (const f of [...tablaVisible.filas, ...tablaVisible.mias]) {
        if (!f.equipo.id) continue;
        empujar({
          id: f.equipo.id, nombre: f.equipo.nombre, escudo: f.equipo.escudo, casa: f.equipo.casa,
          autor: f.equipo.autor, esDueno: !f.equipo.casa && !!alias && f.equipo.autor === alias,
          rentabilidad: f.acumulado ? Number(f.acumulado.rentabilidad) : null,
          difSp: f.acumulado ? Number(f.acumulado.diferencia_pp) : null,
        });
      }
    } else if (vista === "semana" && typeof detalleEnJuego === "object" && detalleEnJuego) {
      for (const f of detalleEnJuego.filas) {
        if (!f.equipo.id || f.rentabilidad == null) continue;
        empujar({
          id: f.equipo.id, nombre: f.equipo.nombre, escudo: f.equipo.escudo, casa: f.equipo.casa,
          autor: f.equipo.autor, esDueno: !f.equipo.casa && !!alias && f.equipo.autor === alias,
          rentabilidad: Number(f.rentabilidad),
          difSp: f.dif_sp == null ? null : Number(f.dif_sp),
        });
      }
    }
    return precargarFichasEnIdle(candidatas);
  }, [vista, tablaVisible, detalleEnJuego, alias]);

  // Las pestañas vecinas se calientan al tener sesión: Mías y su seguimiento abren sin esperar red.
  useEffect(() => {
    if (estado !== "dentro") return;
    precargar("mis-estrategias", (senal) => misEstrategias(senal));
    precargar("seguimiento:resumen", (senal) => getResumenSeguimiento(senal));
  }, [estado]);

  const cerrarFicha = () => {
    if (!fichaParam) return;
    const query = new URLSearchParams(parametros.toString());
    query.delete("ficha");
    const url = rutaEnIdioma(`/liga${query.size ? `?${query}` : ""}`, locale);
    const reducido = typeof window !== "undefined" && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducido) {
      router.push(url, { scroll: false });
      return;
    }
    // La propia salida desmonta a los 200 ms en su efecto; aquí solo se marca.
    setSaliendo(fichaParam);
  };

  // A los 200 ms de fundido, la URL deja de llevar ?ficha= y la columna se desmonta.
  // Si entre medias se navegó por detrás (atrás/adelante), no se empuja nada: solo se desmonta.
  useEffect(() => {
    if (!saliendo) return;
    const query = new URLSearchParams(parametros.toString());
    query.delete("ficha");
    const url = rutaEnIdioma(`/liga${query.size ? `?${query}` : ""}`, locale);
    const temporizador = window.setTimeout(() => {
      setSaliendo(null);
      if (new URLSearchParams(window.location.search).get("ficha") === saliendo) {
        router.push(url, { scroll: false });
      }
    }, 200);
    return () => window.clearTimeout(temporizador);
  }, [saliendo, parametros, router, locale]);

  // Escape cierra la ficha abierta en escritorio, salvo con una hoja por encima.
  useEffect(() => {
    if (!dosColumnas || !fichaParam) return;
    const alPulsar = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      cerrarFicha();
    };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  });

  // Al elegir, la fila se queda a la misma altura en pantalla aunque la lista pase a su columna.
  const [yFilaElegida, setYFilaElegida] = useState<number | null>(null);
  // Al cerrar, el foco vuelve a la fila que estaba abierta.
  const fichaPrevia = useRef<string | null>(null);
  useEffect(() => {
    const previa = fichaPrevia.current;
    fichaPrevia.current = fichaParam;
    if (previa !== null && previa !== fichaParam && escritorio && principal) {
      if (fichaParam !== null && yFilaElegida !== null) {
        const y0 = yFilaElegida;
        const id = fichaParam;
        const raf = requestAnimationFrame(() => {
          setYFilaElegida(null);
          const fila = principal.querySelector<HTMLElement>(`[data-clave=${JSON.stringify(id)}]`);
          if (fila) principal.scrollTop += fila.getBoundingClientRect().top - y0;
        });
        return () => cancelAnimationFrame(raf);
      }
      if (fichaParam === null && saliendo === null) {
        principal.querySelector<HTMLButtonElement>(`[data-clave=${JSON.stringify(previa)}] button`)?.focus();
      }
    }
  }, [fichaParam, escritorio, principal, saliendo, yFilaElegida]);

  const abrir = (id: string | null) => {
    if (!id) {
      router.push(rutaEnIdioma(`/entrar?next=${encodeURIComponent("/liga")}`, locale));
      return;
    }
    if (escritorio && estado === "dentro") {
      // Tocar otra vez la fila abierta la cierra; si estaba saliendo, la reabre.
      if (fichaParam === id) {
        if (saliendo !== null) { setSaliendo(null); return; }
        cerrarFicha();
        return;
      }
      if (saliendo !== null) setSaliendo(null);
      const fila = principal?.querySelector<HTMLElement>(`[data-clave=${JSON.stringify(id)}]`);
      setYFilaElegida(fila ? fila.getBoundingClientRect().top : null);
      const query = new URLSearchParams(parametros.toString());
      query.set("ficha", id);
      router.push(rutaEnIdioma(`/liga?${query}`, locale), { scroll: false });
      return;
    }
    guardarVolver(t("ficha_volver_liga"), `/liga${vista !== "semana" ? `?vista=${vista}` : ""}`, id);
    router.push(`/ficha/${id}`);
  };


  const conSesion = estado === "dentro";
  const tituloPagina = conSesion
    ? <><span className="lv-titulo-movil">{t("league_titulo")}</span><span className="lv-titulo-escritorio">{t("app_liga_titulo_escritorio", { anio })}</span></>
    : t("league_titulo");

  if (cargandoPortada) {
    // El segmentado y la tarjeta de jornadas ocupan su sitio desde el primer momento: nada salta al llegar.
    const recientesYa = typeof recientes === "object" && recientes && recientes.jornadas.length > 0
      ? recientes.jornadas.map((j) => ({ ...j, enJuego: false, sp: j.sp == null ? null : Number(j.sp) })) : null;
    const opcionesCarga: OpcionSegmentoLiga<Vista>[] = [
      { valor: "semana", etiqueta: t("league_este_mes") },
      { valor: "tabla", etiqueta: t("league_clasificacion") },
      ...(admin ? [{ valor: "actividad" as const, etiqueta: t("actividad_pestana") }] : []),
    ];
    return (
      <main className={`scroll liga-escritorio lv-pagina${ancha ? " lv-ancha" : ""}`}>
        <CabeceraApp anio={anio} tituloBarra={tituloBarra} cifraBarra={cifraBarra} cifraBarraTono={cifraBarraTono} />
        <h1 ref={(el) => { titulo.current = el; }} className="lv-titulo">{tituloPagina}</h1>
        <p className="meta anio-escritorio">{anio}</p>
        {estado === "fuera" && <p className="lv-sub">&nbsp;</p>}
        <div className="lv-escritorio-grid con-jornadas">
          {recientesYa ? (
            <aside className="lv-aside">
              <TarjetaJornadas jornadas={recientesYa} cabecera={estado === "dentro"}
                elegidaId={jornadaElegida} onElegir={setJornadaElegida} />
            </aside>
          ) : (
            <aside className="lv-aside">
              <EsqueletoTarjetaJornadas cabecera={estado === "dentro"} />
            </aside>
          )}
          <div className="lv-principal" ref={setPrincipal}>
            <SegmentoLiga etiquetaGrupo={t("league_vista_aria")} valor={vista} onChange={setVista} opciones={opcionesCarga} />
            <div style={{ marginTop: 20 }}><EsqueletoRanking filas={6} /></div>
          </div>
        </div>
        <BarraPestanas />
      </main>
    );
  }

  if (typeof portada === "string") {
    return (
      <main className={`scroll liga-escritorio lv-pagina${ancha ? " lv-ancha" : ""}`}>
        <CabeceraApp anio={anio} tituloBarra={tituloBarra} cifraBarra={cifraBarra} cifraBarraTono={cifraBarraTono} />
        <h1 ref={(el) => { titulo.current = el; }} className="lv-titulo">{tituloPagina}</h1>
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
  // Una sola ListaRanking para semana y clasificación: al cambiar de vista no se desmonta,
  // cambia de entradas y las filas comunes vuelan a su nuevo puesto (FLIP de ListaRanking).
  const traducir = (key: string, values?: Record<string, number | string>) => t(key, values);
  const miAlias = yo?.alias ?? null;
  const jornadaMuestra = semanaVisible(portada, detalleEnJuego, new Date(ahora));
  const entradasSemana = vista === "semana" && typeof jornadaMuestra === "object" && jornadaMuestra
    ? entradasDeJornada(jornadaMuestra, miAlias, abrir) : null;
  const entradasTabla = vista === "tabla" && tablaVisible && tablaVisible.filas.length > 0
    ? entradasDeClasificacion({ clasificacion: tablaVisible, miAlias, onAbrir: abrir }, textosHuecosClasificacion(tablaVisible, traducir))
    : null;
  const rankingDeVista = entradasTabla && tablaVisible ? {
    spBar: tablaVisible.sp_temporada,
    entradas: entradasTabla,
    cabecera: cabeceraDeClasificacion(tablaVisible, traducir, locale),
    pie: t("league_pie_orden"),
    nota: tablaVisible.jornada_provisional != null ? (
      <p className="lv-nota">
        {t("liga_clasificacion_provisional_nota", { numero: tablaVisible.jornada_provisional, total: tablaVisible.temporada.n_jornadas })}
      </p>
    ) : null,
  } : entradasSemana && entradasSemana.length > 0 && typeof jornadaMuestra === "object" && jornadaMuestra ? {
    spBar: jornadaMuestra.jornada.sp_rentabilidad,
    entradas: entradasSemana,
    cabecera: cabeceraDeJornada(jornadaMuestra, traducir, locale),
    pie: pieDeJornada(jornadaMuestra, traducir, locale),
    nota: null,
  } : null;
  const jornadaSubtitulo = (typeof jornadaMuestra === "object" && jornadaMuestra ? jornadaMuestra.jornada : null)
    ?? portada.en_juego ?? portada.ultima_cerrada?.jornada ?? null;
  return (
    <main className={`scroll liga-escritorio lv-pagina${jornadaSubtitulo ? " con-temporada-jornada" : " sin-jornada-subtitulo"}${dosColumnas ? " con-ficha" : ""}${ancha ? " lv-ancha" : ""}${fundeLiga ? ` ${fundeLiga}` : ""}`}>
      <CabeceraApp anio={anio} tituloBarra={tituloBarra} cifraBarra={cifraBarra} cifraBarraTono={cifraBarraTono} />
      <h1 ref={(el) => { titulo.current = el; }} className="lv-titulo">{tituloPagina}</h1>
      <p className="meta anio-escritorio">{anio}</p>

      {temporada === null ? (
        <Vacio
          titulo={portada.proxima
            ? t("league_primera_jornada", { date: fecha(portada.proxima.dia_inicio, new Date(), locale) })
            : t("league_sin_inicio")}
          texto={t("league_sin_inicio_texto")}
          accion={yo
            ? { texto: t("league_crear_estrategia"), onClick: () => { irAPagina("/crear"); } }
            : { texto: t("league_entrar"), onClick: () => { irAPagina(rutaEnIdioma("/entrar?next=/crear", locale)); } }}
        />
      ) : (
        <>
          {(!conSesion || jornadasTarjeta.length === 0) && (jornadaSubtitulo ? (
            <>
              <p className="lv-sub lv-sub-movil">
                {t("league_jornada_de", { round: jornadaSubtitulo.numero, total: temporada.n_jornadas })}
              </p>
              <p className="lv-sub lv-sub-escritorio">
                {t("league_temporada_jornada", { anio, round: jornadaSubtitulo.numero, total: temporada.n_jornadas })}
              </p>
            </>
          ) : (
            <p className="lv-sub">
              {resumenJuego(portada, (key, values) => t(key, values))}
            </p>
          ))}
          <div className={`lv-escritorio-grid${jornadasTarjeta.length > 0 ? " con-jornadas" : ""}`}>
            {jornadasTarjeta.length > 0 && (
              <aside className="lv-aside" ref={conSesion ? (el) => { titulo.current = el; } : undefined}>
                <TarjetaJornadas jornadas={jornadasTarjeta} cabecera={conSesion}
                  elegidaId={jornadaElegida} onElegir={setJornadaElegida}
                  subtitulo={!conSesion || jornadaSubtitulo ? undefined : (
                    <p className="lv-sub">
                      {resumenJuego(portada, (key, values) => t(key, values))}
                    </p>
                  )} />
              </aside>
            )}
            <div className="lv-principal" ref={setPrincipal}>
              <SegmentoLiga etiquetaGrupo={t("league_vista_aria")} valor={vista} onChange={setVista} opciones={opciones} />

              {vista === "actividad" ? (
                actividad === undefined ? <div style={{ marginTop: 20 }}><Cargando filas={4} /></div>
                  : typeof actividad === "string" ? (
                    <ErrorLiga titulo={t("actividad_error")} mensaje={actividad}
                               accion={{ texto: t("league_reintentar"), onClick: refrescarActividad }} />
                  ) : <Actividad items={actividad.items} />
              ) : rankingDeVista ? (
                <div className="lv-bloque">
                  {rankingDeVista.nota}
                  <ListaRanking
                    cabecera={rankingDeVista.cabecera}
                    spBar={rankingDeVista.spBar}
                    ancha={ancha}
                    seleccionada={dosColumnas ? fichaParam : null}
                    planaSinSerie={vista === "semana"}
                    entradas={rankingDeVista.entradas} />
                  {rankingDeVista.pie && <p className="lv-pie">{rankingDeVista.pie}</p>}
                </div>
              ) : vista === "tabla" ? (
                errorVisible ? (
                  <ErrorLiga titulo={t("league_error_clasificacion")} mensaje={errorVisible}
                             accion={{ texto: t("league_reintentar"), onClick: refrescarVisible }} />
                ) : !tablaVisible ? (
                  <div style={{ marginTop: 8 }}><EsqueletoRanking filas={6} /></div>
                ) : (
                  <Vacio titulo={t("league_sin_clasificacion")}
                         texto={textoSinClasificacion(portada, (key, values) => t(key, values), locale)}
                         accion={yo
                           ? { texto: t("league_crear_mia"), onClick: () => { irAPagina("/crear"); } }
                           : { texto: t("league_entrar"), onClick: () => { irAPagina(rutaEnIdioma("/entrar", locale)); } }} />
                )
              ) : jornadaMuestra === undefined ? (
                <div style={{ marginTop: 20 }}><EsqueletoRanking filas={6} /></div>
              ) : typeof jornadaMuestra === "string" ? (
                <ErrorLiga titulo={t("league_error_mes")} mensaje={jornadaMuestra}
                           accion={{ texto: t("league_reintentar"), onClick: refrescarJornada }} />
              ) : !jornadaMuestra ? (
                <SinJornada portada={portada} />
              ) : (
                <p className="callout" style={{ marginTop: 20 }}>
                  {t("league_jornada_sin_cierres")}
                </p>
              )}
            </div>
          </div>
          {dosColumnas && fichaMostrada && (
            <div className={`lv-col-ficha${fichaEnSalida ? " saliendo" : ""}`} key={fichaMostrada}>
              {!pesadaLista && semillaColumna ? (
                <FichaColumnaSemilla id={fichaMostrada} alCargarPesada={alCargarPesada} />
              ) : (
                <FichaContenido id={fichaMostrada} variante="columna" alCerrar={cerrarFicha} />
              )}
            </div>
          )}
        </>
      )}

      <BarraPestanas />
    </main>
  );
}
