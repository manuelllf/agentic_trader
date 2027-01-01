"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConfirmar } from "@/components/Confirmar";
import { normalizeLocale } from "@/i18n/locale";
import {
  apuntar as apuntarApi,
  borrarBorrador,
  borrarEstrategia,
  cadaDia1,
  desapuntar,
  getCatalogoAmpliado,
  getClasificacion,
  getJornadaPublica,
  getPortada,
  leerBorrador,
  miVentana,
  misEstrategias,
  type BorradorGuardado,
  type Catalogo,
  type Clasificacion,
  type Estrategia,
  type JornadaDetalle,
  type Portada,
  type Ventana,
} from "@/lib/liga/api";
import { invalidar, mutar, useCache } from "@/lib/liga/cache";
import { navegarDesdeAccion } from "@/lib/liga/capas";
import { acabaDeAvisar } from "@/lib/liga/errores";
import { precargarFicha } from "@/lib/liga/ficha";
import { getSeguimiento, type SeguimientoEstrategia } from "@/lib/liga/seguimiento";
import { useAhora } from "@/lib/reloj";
import { fecha, jornadaDeEntrada, plazoInscripcion, porcentaje, signo } from "@vennett/liga-dominio";
import { prepararEdicion } from "../_crear/cargaEdicion";
import { BarraPestanas, CabeceraApp, cierreDeCambios } from "../_ui";
import { useLlegada } from "../_ui/Esqueleto";
import { ErrorLiga } from "../_ui/ErrorLiga";
import { Escudo } from "../_ui/Escudo";
import { mezclarColorHex, tinteEscudo } from "../_ui/HaloAmbiental";
import { PuntosPaginador } from "../_ui/PuntosPaginador";
import { usePaginadorHorizontal } from "../_ui/usePaginadorHorizontal";
import { useMediaResuelta } from "../_ui/useMedia";
import { useSesionRequerida } from "../_sesion/SesionContext";
import { claseDe } from "../liga/ListaRanking";
import { SegmentoLiga } from "../liga/SegmentoLiga";
import {
  clasificarEstrategias,
  filtrarEstrategias,
  formatearDiaMesNumero,
  type ElementoMias,
  type FiltroMias,
} from "./modelo";
import type { Periodo } from "@/lib/liga/grafica";
import {
  BotonHojaAcciones, EsqueletoLista, PaginaJugando, PaginaTexto, type AccionesElemento,
} from "./PaginaMias";
import dynamic from "next/dynamic";

// Seguimiento va en su propio paquete: solo se descarga al abrir esa vista (o al pasar el dedo sobre su pestaña).
const VistaSeguimiento = dynamic(
  () => import("./Seguimiento").then((m) => m.VistaSeguimiento),
  { ssr: false },
);
function precargarSeguimiento(): void {
  void import("./Seguimiento");
}
import "../liga/ranking.css";
import "./mias.css";

type ListaEstrategias = Estrategia[] | string;
type VistaMias = "estrategias" | "seguimiento";

const FILTROS: readonly [FiltroMias, string][] = [
  ["todas", "mias_filtro_todas"],
  ["apun", "mias_filtro_apun"],
  ["lista", "mias_filtro_lista"],
  ["borr", "mias_filtro_borr"],
];

const FILTRO_VACIO: Record<Exclude<FiltroMias, "todas">, [string]> = {
  apun: ["mias_filtro_vacio_apun_t"],
  lista: ["mias_filtro_vacio_lista_t"],
  borr: ["mias_filtro_vacio_borr_t"],
};

function parchearFila(id: string, cambios: Partial<Estrategia>) {
  mutar<ListaEstrategias>("mis-estrategias", (prev) => (
    Array.isArray(prev) ? prev.map((e) => (e.id === id ? { ...e, ...cambios } : e)) : prev ?? []));
}

function Esqueleto() {
  const t = useTranslations();
  return (
    <div role="status" aria-live="polite" className="mi-esq">
      <span className="sr-only">{t("common_cargando")}</span>
      <div aria-hidden="true">
        <div className="mi-esq-card">
          <span className="esqueleto-bloque mi-esq-escudo" />
          <div>
            <span className="esqueleto-bloque mi-esq-nombre" />
            <span className="esqueleto-bloque mi-esq-sub" />
          </div>
        </div>
        <span className="esqueleto-bloque mi-esq-cifra" />
        <span className="esqueleto-bloque mi-esq-curva" />
      </div>
    </div>
  );
}

function Aviso({ texto, error, alFin }: { texto: string; error: boolean; alFin: () => void }) {
  useEffect(() => {
    const id = setTimeout(alFin, 3500);
    return () => clearTimeout(id);
  }, [texto, alFin]);
  return <div className="mi-aviso" role={error ? "alert" : "status"}>{texto}</div>;
}

function Filtros({ etiquetaGrupo, opciones, valor, onChange }: {
  etiquetaGrupo: string;
  opciones: { valor: FiltroMias; etiqueta: string }[];
  valor: FiltroMias;
  onChange: (valor: FiltroMias) => void;
}) {
  return (
    <div className="mi-pildoras" role="group" aria-label={etiquetaGrupo}>
      {opciones.map((o) => (
        <button key={o.valor} type="button" aria-pressed={o.valor === valor} onClick={() => onChange(o.valor)}>
          {o.etiqueta}
        </button>
      ))}
    </div>
  );
}

function MiasInterna() {
  const t = useTranslations();
  const router = useRouter();
  const searchParams = useSearchParams();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const { confirmar, dialogo } = useConfirmar();
  const { estado, yo } = useSesionRequerida("/mias");
  const dentro = estado === "dentro";
  const medida = useMediaResuelta("(min-width: 1024px)");
  const escritorio = medida === true;

  // La URL manda cuando cambia por fuera (pestaña Mías, atrás o adelante): se ajusta
  // durante el render, sin efecto, para que URL y vista no queden en sitios distintos.
  const vistaParam = searchParams.get("vista");
  const [vista, setVista] = useState<VistaMias>(
    () => (vistaParam === "seguimiento" ? "seguimiento" : "estrategias"),
  );
  const [vistaParamPrevio, setVistaParamPrevio] = useState(vistaParam);
  if (vistaParam !== vistaParamPrevio) {
    setVistaParamPrevio(vistaParam);
    setVista(vistaParam === "seguimiento" ? "seguimiento" : "estrategias");
  }
  // En la vista de seguimiento no se piden catálogo, portada, ventana ni borrador: no se usan ahí.
  const enEstrategias = vista === "estrategias";
  const { datos: estrategias, fallo, refrescar } = useCache<ListaEstrategias>(
    estado !== "cargando" && dentro ? "mis-estrategias" : null, misEstrategias);
  const { datos: borradorNueva, fallo: falloBorrador } = useCache<BorradorGuardado | null | string>(
    estado !== "cargando" && dentro && enEstrategias ? "borrador:nueva" : null, (senal) => leerBorrador("nueva", senal), 60_000);
  const { datos: catalogo } = useCache<Catalogo | string>(
    dentro && enEstrategias ? "catalogo-ampliado" : null, getCatalogoAmpliado, 300_000);
  const lista = Array.isArray(estrategias) ? estrategias : [];
  const hayJugando = lista.some((e) => e.estado === "jugando");
  const { datos: portada } = useCache<Portada | string>(enEstrategias ? "portada" : null, getPortada, 120_000);
  const temporada = typeof portada === "object" && portada ? portada.temporada : null;
  const jornadaId = typeof portada === "object" && portada ? portada.en_juego?.id ?? null : null;
  const pideClasificacion = dentro && !!yo && hayJugando && !!temporada && enEstrategias;
  const { datos: clasificacion } = useCache<Clasificacion | string>(
    pideClasificacion ? `clasificacion:${yo?.alias ?? ""}` : null,
    (senal) => getClasificacion({ alias: yo?.alias }, senal), 120_000);
  const { datos: jornada } = useCache<JornadaDetalle | string>(
    hayJugando && jornadaId !== null && enEstrategias ? `jornada:${jornadaId}` : null,
    (senal) => getJornadaPublica(jornadaId as number, senal), 120_000);
  const { datos: seguimiento } = useCache<SeguimientoEstrategia[] | string>(
    dentro && enEstrategias ? "seguimiento" : null, getSeguimiento);
  const { datos: ventanas } = useCache<Ventana[] | string>(dentro && enEstrategias ? "ventana" : null, miVentana);

  const [filtro, setFiltro] = useState<FiltroMias>("todas");
  const [crearSeguimiento, setCrearSeguimiento] = useState(false);
  const [pagina, setPagina] = useState(0);
  const [periodo, setPeriodo] = useState<Periodo>("total");
  const [ocupada, setOcupada] = useState<string | null>(null);
  // `vez` cambia en cada aviso: el mismo texto dos veces seguidas reinicia su tiempo.
  const [aviso, setAviso] = useState<{ texto: string; error: boolean; vez: number } | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const ultimoColorLuzRef = useRef<string | null>(null);

  const cerrarAviso = () => setAviso(null);
  const avisar = (texto: string, error = false) => {
    // Un fallo del servidor o de red ya sale en el aviso flotante compartido: no se repite encima.
    if (error && acabaDeAvisar(texto)) return;
    setAviso((a) => ({ texto, error, vez: (a?.vez ?? 0) + 1 }));
  };

  // Se pinta con las estrategias y el borrador; el resto (puestos, novedades, ventana) rellena detrás sin mover nada.
  const listo = Array.isArray(estrategias) && (borradorNueva !== undefined || falloBorrador);
  const fundeMias = useLlegada(!listo && vista === "estrategias");

  const borradorObj = typeof borradorNueva === "object" ? borradorNueva : null;
  const catalogoObj = typeof catalogo === "object" && catalogo ? catalogo : null;
  const portadaObj = typeof portada === "object" && portada ? portada : null;
  const ahora = useAhora();
  const jornadaEntrada = jornadaDeEntrada(portadaObj, ahora);
  const plazoEntrada = jornadaEntrada ? plazoInscripcion(jornadaEntrada.dia_inicio) : null;
  const jornadaObj = typeof jornada === "object" && jornada ? jornada : null;
  const clasifObj = typeof clasificacion === "object" && clasificacion ? clasificacion : null;

  const todas = clasificarEstrategias(lista, borradorObj, t("mias_sin_nombre"));
  const filtradas = filtrarEstrategias(todas, filtro);
  const paginaSegura = Math.max(0, Math.min(pagina, Math.max(0, filtradas.length - 1)));

  // La estrategia de la URL es la unica verdad: si coincide por valor con la actual no hace nada;
  // si difiere, es un cambio externo (aviso, enlace o atras) y mueve vista, scroll, puntos y luz.
  const estrategiaParam = searchParams.get("estrategia");
  const [estrategiaParamPrevia, setEstrategiaParamPrevia] = useState<string | null | undefined>(undefined);
  if (estrategiaParam !== estrategiaParamPrevia) {
    const esDestino = (e: ElementoMias) =>
      estrategiaParam !== null && (e.id === estrategiaParam || e.nombre === estrategiaParam);
    const idxFiltrada = estrategiaParam ? filtradas.findIndex(esDestino) : -1;
    const idxTodas = estrategiaParam ? todas.findIndex(esDestino) : -1;
    const esperandoEstrategias = !Array.isArray(estrategias) && !fallo;
    const esperandoBorrador = estrategiaParam === "__nueva__" && borradorNueva === undefined && !falloBorrador;
    if (estrategiaParam === null || (!esperandoEstrategias && !esperandoBorrador)) {
      setEstrategiaParamPrevia(estrategiaParam);
      if (idxFiltrada >= 0) {
        if (idxFiltrada !== paginaSegura) setPagina(idxFiltrada);
      } else if (idxTodas >= 0) {
        setFiltro("todas");
        setPagina(idxTodas);
      } else if (paginaSegura !== 0) {
        setPagina(0);
      }
    }
  }
  const escribirEstrategia = (id: string | null) => {
    const q = new URLSearchParams(searchParams.toString());
    if (id) q.set("estrategia", id); else q.delete("estrategia");
    const qs = q.toString();
    router.replace(qs ? `/mias?${qs}` : "/mias", { scroll: false });
  };
  const registrarYLeerDestino = (idx: number) => {
    setPagina(idx);
    escribirEstrategia(filtradas[idx]?.id ?? null);
  };
  const { paginadorRef, progreso, irAPagina: moverPagina, alScroll: alScrollPaginador } = usePaginadorHorizontal({
    activo: !escritorio && vista === "estrategias" && listo && filtradas.length > 0,
    total: filtradas.length,
    pagina: paginaSegura,
    onPagina: registrarYLeerDestino,
    clave: filtro,
  });

  const porSeguimiento = Array.isArray(seguimiento) ? new Map(seguimiento.map((r) => [r.estrategia_id, r])) : null;
  const porVentana = Array.isArray(ventanas) ? new Map(ventanas.map((v) => [v.estrategia_id, v])) : null;
  const porClasificacion = clasifObj
    ? new Map([...clasifObj.filas, ...clasifObj.mias].filter((f) => f.equipo.id !== null).map((f) => [f.equipo.id, f]))
    : null;
  const totalClasificacion = clasifObj?.total ?? portadaObj?.inscritas_en_juego ?? null;
  const porJornada = jornadaObj
    ? new Map(jornadaObj.filas.filter((f) => f.equipo.id !== null).map((f) => [f.equipo.id, f]))
    : null;

  // El paginador lleva key={filtro}: al cambiar de filtro se monta de nuevo y vuelve al inicio.
  const cambiarFiltro = (nuevo: FiltroMias) => {
    setFiltro(nuevo);
    setPagina(0);
    escribirEstrategia(null);
  };

  const irAPagina = (idx: number) => moverPagina(idx, true);

  const conOcupada = async <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
    setOcupada(id);
    try { return await fn(); } finally { setOcupada(null); }
  };

  const accionesDe = (el: ElementoMias): AccionesElemento => ({
    alEditar: () => navegarDesdeAccion(router, el.esNueva ? "/crear" : `/crear/${el.id}`),
    alAcercarEdicion: () => {
      if (el.esNueva) return;
      router.prefetch(`/crear/${el.id}`, { kind: "full" });
      prepararEdicion(el.id);
    },
    alAbrirVentana: () => navegarDesdeAccion(router, `/crear/${el.id}`),
    alAceptarRevision: (nombre) => avisar(t("mias_entra_lunes_ok", { nombre })),
    alApuntar: () => void conOcupada(el.id, async () => {
      const r = await apuntarApi(el.id);
      if (typeof r === "string") avisar(r, true);
      else {
        parchearFila(el.id, r);
        if (r.estado === "jugando" && jornadaId !== null) invalidar(`jornada:${jornadaId}`);
        avisar(t("mias_toast_entra", { nombre: el.nombre }));
        if (filtro === "lista") cambiarFiltro("todas");
      }
    }),
    alQuitar: () => void conOcupada(el.id, async () => {
      const r = await desapuntar(el.id);
      if (typeof r === "string") avisar(r, true);
      else { parchearFila(el.id, r); avisar(t("mias_toast_sale", { nombre: el.nombre })); }
    }),
    alCadaMes: (opcion: "revisar" | "mantener") => void conOcupada(el.id, async () => {
      const anterior = mutar<ListaEstrategias>("mis-estrategias", (prev) => (
        Array.isArray(prev) ? prev.map((x) => (x.id === el.id ? { ...x, cada_dia_1: opcion } : x)) : prev ?? []));
      const r = await cadaDia1(el.id, opcion);
      if (typeof r === "string") {
        avisar(r, true);
        if (anterior !== undefined) mutar<ListaEstrategias>("mis-estrategias", () => anterior);
      } else {
        parchearFila(el.id, r);
        avisar(t(opcion === "revisar" ? "mias_toast_revisar" : "mias_toast_mantener"));
      }
    }),
    alBorrar: async () => {
      if (!(await confirmar({
        titulo: t("mias_borrar_t", { nombre: el.nombre }),
        texto: t("mias_borrar_d"),
        aceptar: t("mias_menu_borrar"),
        peligro: true,
      }))) return;
      await conOcupada(el.id, async () => {
        if (el.esNueva && el.revisionBorrador != null) {
          const r = await borrarBorrador("nueva", el.revisionBorrador);
          if (typeof r === "string") avisar(r, true);
          else { mutar("borrador:nueva", () => null); avisar(t("mias_toast_borrada")); }
          return;
        }
        const r = await borrarEstrategia(el.id);
        if (typeof r === "string") avisar(r, true);
        else {
          mutar<ListaEstrategias>("mis-estrategias", (prev) => (Array.isArray(prev) ? prev.filter((x) => x.id !== el.id) : prev ?? []));
          avisar(t("mias_toast_borrada"));
        }
      });
    },
  });

  const novedadDe = (id: string): string | null => {
    const r = porSeguimiento?.get(id);
    if (!r || r.primera_revision) return null;
    const c = r.cambio_desde_revision;
    if (c && (c.entradas.length || c.salidas.length)) {
      return t("strategies_change_count", { count: c.entradas.length + c.salidas.length });
    }
    return r.resultado_nuevo ? t("mias_nuevo_resultado") : null;
  };

  const ventanaDe = (id: string): string | null => {
    const v = porVentana?.get(id);
    if (!v) return null;
    if (v.fase === "cambios") {
      const c = cierreDeCambios(v.cierra, locale);
      return t("mias_cambios_hasta", { date: c.dia, time: c.hora });
    }
    if (v.fase === "formando") return t("window_mine_forming");
    return v.proxima?.length ? t("window_mine_proxima") : null;
  };

  const estadoTextoCorto = (el: ElementoMias): string => {
    if (el.estado === "borr") return t("mias_borrador");
    if (el.estado === "lista") return t("mias_lista_para_apuntar");
    if (el.estado === "prox") {
      const dia = portadaObj?.proxima?.dia_inicio ? formatearDiaMesNumero(portadaObj.proxima.dia_inicio, locale) : null;
      return dia ? t("mias_empieza_dia", { dia }) : t("mias_empieza_lunes");
    }
    const fila = porClasificacion?.get(el.id);
    if (fila && totalClasificacion) {
      return t("mias_en_liga_puesto", { puesto: fila.posicion, total: totalClasificacion });
    }
    // Jugar es lo normal: sin puesto no hay nada que decir.
    return "";
  };

  const opcionesFiltro = FILTROS.map(([valor, clave]) => ({ valor, etiqueta: t(clave) }));
  const opcionesVista = [
    { valor: "estrategias" as const, etiqueta: t("seguimiento_vista_estrategias") },
    { valor: "seguimiento" as const, etiqueta: t("seguimiento_vista_seguimiento") },
  ];
  const cambiarVista = (nueva: VistaMias) => {
    setVista(nueva);
    setCrearSeguimiento(false);
    const p = new URLSearchParams(searchParams.toString());
    if (nueva === "seguimiento") {
      p.set("vista", "seguimiento");
    } else {
      p.delete("vista");
      p.delete("cartera");
      p.delete("lista");
      p.delete("empresa");
      p.delete("pos");
      p.delete("tab");
    }
    const qs = p.toString();
    router.replace(qs ? `/mias?${qs}` : "/mias", { scroll: false });
  };

  const alSeleccionSeguimiento = (sel: { tipo: "cartera" | "lista"; id: string } | null) => {
    const p = new URLSearchParams(searchParams.toString());
    p.set("vista", "seguimiento");
    p.delete("cartera");
    p.delete("lista");
    p.delete("empresa");
    p.delete("pos");
    p.delete("tab");
    if (sel) p.set(sel.tipo, sel.id);
    router.replace(`/mias?${p.toString()}`, { scroll: false });
  };
  const selectorVistaDesk = (
    <span style={{ display: "contents" }} onPointerEnter={precargarSeguimiento} onFocus={precargarSeguimiento}>
      <SegmentoLiga
        className="mi-filtro mi-vista"
        etiquetaGrupo={t("seguimiento_vista_aria")}
        valor={vista}
        opciones={opcionesVista}
        onChange={cambiarVista}
      />
    </span>
  );
  const seleccionada = filtradas.length > 0 ? filtradas[paginaSegura] ?? null : null;
  const mostrarFiltro = !fallo && typeof estrategias !== "string" && (!listo || todas.length > 0);
  const hasta = jornadaObj ? jornadaObj.hasta ?? jornadaObj.jornada.dia_fin : null;

  // Color de la luz de FondoLuz: sigue el escudo al deslizar y vuelve al petrol en Seguimiento o al salir.
  const colorLuzActivo = vista === "estrategias" && seleccionada ? (() => {
    if (escritorio || filtradas.length <= 1) return tinteEscudo(seleccionada.escudo);
    const pos = Math.max(0, Math.min(filtradas.length - 1, progreso));
    const i = Math.floor(pos);
    const j = Math.min(filtradas.length - 1, i + 1);
    return mezclarColorHex(
      tinteEscudo(filtradas[i]!.escudo),
      tinteEscudo(filtradas[j]!.escudo),
      pos - i,
    );
  })() : null;

  useEffect(() => {
    const lg = mainRef.current?.closest<HTMLElement>(".lg");
    if (!lg) return;
    if (colorLuzActivo) {
      if (ultimoColorLuzRef.current !== colorLuzActivo) {
        lg.style.setProperty("--mi-luz-color", colorLuzActivo);
        ultimoColorLuzRef.current = colorLuzActivo;
      }
    } else if (ultimoColorLuzRef.current !== null) {
      lg.style.removeProperty("--mi-luz-color");
      ultimoColorLuzRef.current = null;
    }
  }, [colorLuzActivo]);

  // El paquete de Seguimiento se calienta en segundo plano para que el cambio de vista sea al instante.
  useEffect(() => {
    if (!dentro) return;
    let cancelado = false;
    const hacer = () => { if (!cancelado) precargarSeguimiento(); };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | undefined;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    if (typeof w.requestIdleCallback === "function") idleId = w.requestIdleCallback(hacer, { timeout: 3000 });
    else temporizador = setTimeout(hacer, 1200);
    return () => {
      cancelado = true;
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
      if (temporizador !== undefined) clearTimeout(temporizador);
    };
  }, [dentro]);

  // Captura .lg al montar: al desmontar React ya desconecto <main> y closest() devolveria null.
  useEffect(() => {
    const lg = mainRef.current?.closest<HTMLElement>(".lg") ?? null;
    return () => {
      lg?.style.removeProperty("--mi-luz-color");
      ultimoColorLuzRef.current = null;
    };
  }, []);

  // Sin botón de crear: en escritorio ya está «+ Crear» en el menú lateral.
  const cabEscritorio = (
    <div className="mi-dcab">
      <h1>{t("mias_titulo")}</h1>
    </div>
  );
  const filtroVacio = filtradas.length === 0 && filtro !== "todas" ? (
    <div className="mi-vacio-app">
      <h2>{t(FILTRO_VACIO[filtro][0])}</h2>
    </div>
  ) : null;

  let contenido;
  if (fallo || typeof estrategias === "string") {
    contenido = (
      <ErrorLiga
        titulo={t("mias_error_t")}
        mensaje={typeof estrategias === "string" ? estrategias : t("mias_error_texto")}
        accion={{ texto: t("mias_reintentar"), onClick: () => { void refrescar(); } }}
      />
    );
  } else if (!listo) {
    contenido = <Esqueleto />;
  } else if (todas.length === 0) {
    contenido = (
      <div className="mi-vacio-app">
        <h2>{t("mias_vacia_t")}</h2>
        <p>{t("mias_vacia_d")}</p>
        <button type="button" className="mi-boton-pri" onClick={() => router.push("/crear")}>
          {t("mias_escribir_primera")}
        </button>
      </div>
    );
  } else if (escritorio) {
    const sel = seleccionada;
    const filaSel = sel ? porClasificacion?.get(sel.id) : undefined;
    const fjSel = sel ? porJornada?.get(sel.id) : undefined;
    const accSel = sel ? accionesDe(sel) : null;

    contenido = (
      <div className="mi-desk">
        <div className="mi-maestro">
          {cabEscritorio}
          {selectorVistaDesk}
          <Filtros etiquetaGrupo={t("mias_filtro_aria")} opciones={opcionesFiltro} valor={filtro} onChange={cambiarFiltro} />
          {filtroVacio ?? (
            <section className="mi-maestro-card" aria-label={t("mias_lista_aria")}>
              <ul className="mi-maestro-lista">
                {filtradas.map((el, idx) => {
                  const activa = idx === paginaSegura;
                  const fj = el.estado === "jug" ? porJornada?.get(el.id) : undefined;
                  const vs = fj?.dif_sp != null ? Number(fj.dif_sp) : null;
                  const rent = fj?.rentabilidad != null ? Number(fj.rentabilidad) : null;
                  const novedad = el.estado === "jug" ? novedadDe(el.id) : null;
                  const avisoVentana = ventanaDe(el.id);
                  const subExtra = novedad ?? avisoVentana;
                  const claseVs = claseDe(vs);

                  return (
                    <li key={el.id} className={`mi-maestro-item${activa ? " activa" : ""}`}>
                      <button
                        type="button"
                        className="mi-maestro-btn"
                        aria-current={activa ? "true" : undefined}
                        onPointerEnter={() => { if (el.estado !== "borr") precargarFicha(el.id, { id: el.id, nombre: el.nombre, escudo: el.escudo, esDueno: true }); }}
                        onPointerDown={() => { if (el.estado !== "borr") precargarFicha(el.id, { id: el.id, nombre: el.nombre, escudo: el.escudo, esDueno: true }); }}
                        onFocus={() => { if (el.estado !== "borr") precargarFicha(el.id, { id: el.id, nombre: el.nombre, escudo: el.escudo, esDueno: true }); }}
                        onClick={() => irAPagina(idx)}
                      >
                        <span className="mi-maestro-escudo" aria-hidden="true">
                          <Escudo valor={el.escudo} tamano={40} etiqueta={t("strategies_crest", { name: el.nombre })} />
                        </span>
                        <span className="mi-maestro-txt">
                          <b>{el.nombre}</b>
                          {(subExtra || estadoTextoCorto(el)) && (
                            <small className={subExtra ? "nuevo" : undefined}>{subExtra ?? estadoTextoCorto(el)}</small>
                          )}
                        </span>
                        {el.estado === "jug" ? (
                          <span className="mi-maestro-cif num">
                            <b>{rent != null ? porcentaje(rent, 1, locale) : "-"}</b>
                            <small className={claseVs || undefined}>
                              {vs != null ? `${signo(vs, 1, locale)} ${t("league_modo_vs")}` : "-"}
                            </small>
                          </span>
                        ) : null}
                      </button>
                      <BotonHojaAcciones
                        elemento={el}
                        ocupada={ocupada === el.id}
                        tieneVentana={Boolean(porVentana?.get(el.id))}
                        acciones={accionesDe(el)}
                        className="mi-maestro-mas"
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {hayJugando && hasta && (
            <p className="mi-maestro-pie">{t("mias_pie_cierres", { date: fecha(hasta, new Date(), locale) })}</p>
          )}
        </div>

        {sel && accSel && !filtroVacio && (
          <section className="mi-detalle" aria-label={t("mias_detalle_aria", { nombre: sel.nombre })}>
            {sel.estado === "jug" ? (
              <PaginaJugando
                key={sel.id}
                elemento={sel}
                cercana
                activa
                periodo={periodo}
                alCambiarPeriodo={setPeriodo}
                ventana={porVentana?.get(sel.id)}
                puesto={filaSel?.posicion ?? null}
                totalLiga={totalClasificacion}
                vsSpJornada={fjSel?.dif_sp != null ? Number(fjSel.dif_sp) : null}
                diaFinJornada={portadaObj?.en_juego?.dia_fin ?? null}
                ocupada={ocupada === sel.id}
                acciones={accSel}
                escritorio
              />
            ) : (
              <PaginaTexto
                key={sel.id}
                elemento={sel}
                cercana
                activa
                catalogo={catalogoObj}
                proximaNumero={jornadaEntrada?.numero ?? null}
                proximaDiaInicio={jornadaEntrada?.dia_inicio ?? null}
                proximaCierre={plazoEntrada}
                ocupada={ocupada === sel.id}
                acciones={accSel}
                escritorio
              />
            )}
          </section>
        )}
      </div>
    );
  } else if (filtroVacio) {
    contenido = filtroVacio;
  } else {
    contenido = (
      <div className="mi-movil">
        <PuntosPaginador
          className="mi-indicador"
          total={filtradas.length}
          activa={paginaSegura}
          progreso={Math.max(0, Math.min(filtradas.length - 1, progreso))}
          etiquetaGrupo={t("mias_pagina_de", { actual: paginaSegura + 1, total: filtradas.length })}
          etiquetaPunto={(i) => t("mias_ir_pagina", { nombre: filtradas[i]?.nombre ?? "" })}
          onIr={irAPagina}
        />
        <div
          ref={paginadorRef}
          key={filtro}
          className="mi-paginador"
          onScroll={alScrollPaginador}
          role="region"
          aria-label={t("mias_lista_aria")}
        >
          {filtradas.map((el, i) => {
            const cercana = Math.abs(i - paginaSegura) <= 1;
            const fila = porClasificacion?.get(el.id);
            const fj = porJornada?.get(el.id);
            const acc = accionesDe(el);
            return (
              <div key={el.id} className="mi-pag-env">
                {el.estado === "jug" ? (
                  <PaginaJugando
                    elemento={el}
                    cercana={cercana}
                    activa={i === paginaSegura}
                    periodo={periodo}
                    alCambiarPeriodo={setPeriodo}
                    ventana={porVentana?.get(el.id)}
                    puesto={fila?.posicion ?? null}
                    totalLiga={totalClasificacion}
                    vsSpJornada={fj?.dif_sp != null ? Number(fj.dif_sp) : null}
                    diaFinJornada={portadaObj?.en_juego?.dia_fin ?? null}
                    ocupada={ocupada === el.id}
                    acciones={acc}
                  />
                ) : (
                  <PaginaTexto
                    elemento={el}
                    cercana={cercana}
                    activa={i === paginaSegura}
                    catalogo={catalogoObj}
                    proximaNumero={jornadaEntrada?.numero ?? null}
                    proximaDiaInicio={jornadaEntrada?.dia_inicio ?? null}
                    proximaCierre={plazoEntrada}
                    ocupada={ocupada === el.id}
                    acciones={acc}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Sin sesión dentro no se monta Seguimiento: nada pide datos antes de la redirección.
  if (vista === "seguimiento" && dentro) {
    contenido = (
      <VistaSeguimiento
        escritorio={escritorio}
        estrategias={lista}
        avisar={avisar}
        abrirNuevo={crearSeguimiento}
        onCerrarNuevo={() => setCrearSeguimiento(false)}
        selectorVista={escritorio ? <>{cabEscritorio}{selectorVistaDesk}</> : undefined}
        onAbrirNuevo={() => setCrearSeguimiento(true)}
        carteraInicial={searchParams.get("cartera")}
        listaInicial={searchParams.get("lista")}
        onSeleccionCambio={alSeleccionSeguimiento}
      />
    );
  }

  if (medida === null) {
    return (
      <main ref={mainRef} className="scroll lv-pagina mi">
        <Esqueleto />
        <BarraPestanas />
      </main>
    );
  }

  const estrategiasConBarra = listo && !fallo && typeof estrategias !== "string" && todas.length > 0;
  if (escritorio && vista === "estrategias" && !estrategiasConBarra) {
    // Cargando ya pinta las dos columnas del final para que nada salte.
    const cargando = !listo && !fallo && typeof estrategias !== "string";
    contenido = (
      <div className="mi-desk">
        <div className="mi-maestro">{cabEscritorio}{selectorVistaDesk}{cargando ? <><Filtros etiquetaGrupo={t("mias_filtro_aria")} opciones={opcionesFiltro} valor={filtro} onChange={cambiarFiltro} /><EsqueletoLista /></> : contenido}</div>
        {cargando && <div className="mi-detalle">{contenido}</div>}
      </div>
    );
  }

  return (
    <main ref={mainRef} className={`scroll lv-pagina mi${fundeMias ? ` ${fundeMias}` : ""}`} data-luz-escudo={colorLuzActivo ? "1" : undefined}>
      {!escritorio && (
        <CabeceraApp
          grande
          titulo={t("mias_titulo")}
          derecha={(
            <button
              type="button"
              className="cab-icono"
              aria-label={t(vista === "seguimiento" ? "seguimiento_crear_aria" : "app_mias_crear")}
              onClick={() => (vista === "seguimiento" ? setCrearSeguimiento(true) : router.push("/crear"))}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
          )}
        />
      )}
      {!escritorio && dentro && (
        <span style={{ display: "contents" }} onPointerEnter={precargarSeguimiento} onFocus={precargarSeguimiento}>
          <SegmentoLiga
            className="mi-filtro"
            etiquetaGrupo={t("seguimiento_vista_aria")}
            valor={vista}
            opciones={opcionesVista}
            onChange={cambiarVista}
          />
        </span>
      )}
      {!escritorio && vista === "estrategias" && mostrarFiltro && (
        <Filtros etiquetaGrupo={t("mias_filtro_aria")} opciones={opcionesFiltro} valor={filtro} onChange={cambiarFiltro} />
      )}
      {contenido}
      {aviso && <Aviso key={aviso.vez} texto={aviso.texto} error={aviso.error} alFin={cerrarAviso} />}
      <BarraPestanas />
      {dialogo}
    </main>
  );
}

// useSearchParams exige un límite Suspense en esta misma página.
export default function Mias() {
  return (
    <Suspense fallback={null}>
      <MiasInterna />
    </Suspense>
  );
}
