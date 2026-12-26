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
import { mutar, useCache } from "@/lib/liga/cache";
import { precargarFicha } from "@/lib/liga/ficha";
import { getSeguimiento, type SeguimientoEstrategia } from "@/lib/liga/seguimiento";
import { fecha, porcentaje, signo } from "@vennett/liga-dominio";
import { BarraPestanas, CabeceraApp, Escudo, cierreDeCambios } from "../_ui";
import { useMedia } from "../_ui/useMedia";
import { useSesionRequerida } from "../_sesion/SesionContext";
import { claseDe } from "../liga/ListaRanking";
import { SegmentoLiga } from "../liga/SegmentoLiga";
import { tinteEscudo } from "../_crear/cartera";
import {
  clasificarEstrategias,
  filtrarEstrategias,
  formatearDiaMesNumero,
  type ElementoMias,
  type FiltroMias,
  type PeriodoMias,
} from "./modelo";
import { PaginaJugando, PaginaTexto, type AccionesElemento } from "./PaginaMias";
import { VistaSeguimiento } from "./Seguimiento";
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

const FILTRO_VACIO: Record<Exclude<FiltroMias, "todas">, [string, string]> = {
  apun: ["mias_filtro_vacio_apun_t", "mias_filtro_vacio_apun_d"],
  lista: ["mias_filtro_vacio_lista_t", "mias_filtro_vacio_lista_d"],
  borr: ["mias_filtro_vacio_borr_t", "mias_filtro_vacio_borr_d"],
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
        <span className="esqueleto-bloque mi-esq-cuenta" />
        <span className="esqueleto-bloque mi-esq-cab" />
        <div className="mi-esq-card">
          <span className="esqueleto-bloque" style={{ width: 54, height: 54, borderRadius: 14 }} />
          <div style={{ flex: 1 }}>
            <span className="esqueleto-bloque" style={{ display: "block", width: "58%", height: 22 }} />
            <span className="esqueleto-bloque" style={{ display: "block", width: "36%", height: 14, marginTop: 8 }} />
          </div>
        </div>
        <span className="esqueleto-bloque" style={{ display: "block", width: "42%", height: 52, marginTop: 28, borderRadius: 10 }} />
        <span className="esqueleto-bloque" style={{ display: "block", width: "100%", height: 180, marginTop: 20, borderRadius: 12 }} />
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

function MiasInterna() {
  const t = useTranslations();
  const router = useRouter();
  const searchParams = useSearchParams();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const { confirmar, dialogo } = useConfirmar();
  const { estado, yo } = useSesionRequerida("/mias");
  const dentro = estado === "dentro";
  const escritorio = useMedia("(min-width: 1024px)");

  const { datos: estrategias, fallo, refrescar } = useCache<ListaEstrategias>(
    estado !== "cargando" && dentro ? "mis-estrategias" : null, misEstrategias);
  const { datos: borradorNueva } = useCache<BorradorGuardado | null | string>(
    estado !== "cargando" && dentro ? "borrador:nueva" : null, (senal) => leerBorrador("nueva", senal), 60_000);
  const { datos: catalogo } = useCache<Catalogo | string>(
    dentro ? "catalogo-ampliado" : null, getCatalogoAmpliado, 300_000);
  const lista = Array.isArray(estrategias) ? estrategias : [];
  const hayJugando = lista.some((e) => e.estado === "jugando");
  const { datos: portada, fallo: falloPortada } = useCache<Portada | string>("portada", getPortada, 120_000);
  const temporada = typeof portada === "object" && portada ? portada.temporada : null;
  const jornadaId = typeof portada === "object" && portada ? portada.en_juego?.id ?? null : null;
  const pideClasificacion = dentro && !!yo && hayJugando && !!temporada;
  const { datos: clasificacion, fallo: falloClasificacion } = useCache<Clasificacion | string>(
    pideClasificacion ? `clasificacion:${yo?.alias ?? ""}` : null,
    (senal) => getClasificacion({ alias: yo?.alias }, senal), 120_000);
  const { datos: jornada, fallo: falloJornada } = useCache<JornadaDetalle | string>(
    hayJugando && jornadaId !== null ? `jornada:${jornadaId}` : null,
    (senal) => getJornadaPublica(jornadaId as number, senal), 120_000);
  const { datos: seguimiento, fallo: falloSeguimiento } = useCache<SeguimientoEstrategia[] | string>(
    dentro ? "seguimiento" : null, getSeguimiento);
  const { datos: ventanas, fallo: falloVentanas } = useCache<Ventana[] | string>(dentro ? "ventana" : null, miVentana);

  const [filtro, setFiltro] = useState<FiltroMias>("todas");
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
  const [crearSeguimiento, setCrearSeguimiento] = useState(false);
  const [pagina, setPagina] = useState(0);
  const [periodo, setPeriodo] = useState<PeriodoMias>("T");
  const [ocupada, setOcupada] = useState<string | null>(null);
  // `vez` cambia en cada aviso: el mismo texto dos veces seguidas reinicia su tiempo.
  const [aviso, setAviso] = useState<{ texto: string; error: boolean; vez: number } | null>(null);
  const paginadorRef = useRef<HTMLDivElement>(null);

  const cerrarAviso = () => setAviso(null);
  const avisar = (texto: string, error = false) => setAviso((a) => ({ texto, error, vez: (a?.vez ?? 0) + 1 }));

  const llego = (dato: unknown, fallado: boolean, hace: boolean = true) => !hace || dato !== undefined || fallado;
  const listo = Array.isArray(estrategias)
    && llego(seguimiento, falloSeguimiento) && llego(ventanas, falloVentanas)
    && llego(portada, falloPortada)
    && llego(clasificacion, falloClasificacion, pideClasificacion)
    && llego(jornada, falloJornada, hayJugando && jornadaId !== null);

  const borradorObj = typeof borradorNueva === "object" ? borradorNueva : null;
  const catalogoObj = typeof catalogo === "object" && catalogo ? catalogo : null;
  const portadaObj = typeof portada === "object" && portada ? portada : null;
  const jornadaObj = typeof jornada === "object" && jornada ? jornada : null;
  const clasifObj = typeof clasificacion === "object" && clasificacion ? clasificacion : null;

  const todas = clasificarEstrategias(lista, borradorObj, t("mias_sin_nombre"));
  const filtradas = filtrarEstrategias(todas, filtro);
  const paginaSegura = Math.max(0, Math.min(pagina, Math.max(0, filtradas.length - 1)));

  // La estrategia de la URL manda igual que `vista`: se resuelve durante el render
  // cuando cambia por fuera (id primero, nombre para avisos viejos), y al paginar a mano
  // se escribe en la dirección, para que página, dirección e historial coincidan siempre.
  // Si el filtro activo la esconde, el destino manda: se limpia el filtro.
  const estrategiaParam = searchParams.get("estrategia");
  const [estrategiaParamPrevia, setEstrategiaParamPrevia] = useState<string | null | undefined>(undefined);
  if (estrategiaParam !== estrategiaParamPrevia) {
    const esDestino = (e: ElementoMias) =>
      estrategiaParam !== null && (e.id === estrategiaParam || e.nombre === estrategiaParam);
    const idxFiltrada = estrategiaParam ? filtradas.findIndex(esDestino) : -1;
    const idxTodas = estrategiaParam ? todas.findIndex(esDestino) : -1;
    if (estrategiaParam === null || idxFiltrada >= 0 || todas.length > 0) {
      setEstrategiaParamPrevia(estrategiaParam);
      if (idxFiltrada >= 0) {
        setPagina(idxFiltrada);
      } else if (idxTodas >= 0) {
        setFiltro("todas");
        setPagina(idxTodas);
      } else {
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

  const irAPagina = (idx: number) => {
    const el = paginadorRef.current;
    setPagina(idx);
    escribirEstrategia(filtradas[idx]?.id ?? null);
    if (el && el.clientWidth > 0) {
      el.scrollTo({ left: idx * el.clientWidth, behavior: "smooth" });
    }
  };

  const alScrollPaginador = () => {
    const el = paginadorRef.current;
    if (!el || el.clientWidth <= 0 || filtradas.length === 0) return;
    const idx = Math.max(0, Math.min(filtradas.length - 1, Math.round(el.scrollLeft / el.clientWidth)));
    if (idx === paginaSegura) return;
    setPagina(idx);
    escribirEstrategia(filtradas[idx]?.id ?? null);
  };

  const alternarPeriodo = () => setPeriodo((p) => (p === "T" ? "J" : "T"));

  const conOcupada = async <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
    setOcupada(id);
    try { return await fn(); } finally { setOcupada(null); }
  };

  const accionesDe = (el: ElementoMias): AccionesElemento => ({
    alEditar: () => router.push(el.esNueva ? "/crear" : `/crear/${el.id}`),
    alAbrirVentana: () => router.push(`/crear/${el.id}`),
    alAceptarRevision: (nombre) => avisar(t("mias_entra_lunes_ok", { nombre })),
    alApuntar: () => void conOcupada(el.id, async () => {
      const r = await apuntarApi(el.id);
      if (typeof r === "string") avisar(r, true);
      else {
        parchearFila(el.id, r);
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
      return t("mias_puesto_liga", { puesto: fila.posicion, total: totalClasificacion });
    }
    return t("mias_en_la_liga");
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
    }
    const qs = p.toString();
    router.replace(qs ? `/mias?${qs}` : "/mias", { scroll: false });
  };

  const alSeleccionSeguimiento = (sel: { tipo: "cartera" | "lista"; id: string } | null) => {
    const p = new URLSearchParams(searchParams.toString());
    p.set("vista", "seguimiento");
    p.delete("cartera");
    p.delete("lista");
    if (sel) p.set(sel.tipo, sel.id);
    router.replace(`/mias?${p.toString()}`, { scroll: false });
  };
  const selectorVistaDesk = (
    <SegmentoLiga
      className="mi-filtro-desk mi-vista-desk"
      etiquetaGrupo={t("seguimiento_vista_aria")}
      valor={vista}
      opciones={opcionesVista}
      onChange={cambiarVista}
    />
  );
  const seleccionada = filtradas.length > 0 ? filtradas[paginaSegura] ?? null : null;
  const colorHalo = !escritorio
    ? (vista === "seguimiento" ? "var(--accent)" : seleccionada ? tinteEscudo(seleccionada.escudo) : null)
    : null;
  const mostrarFiltro = listo && !fallo && typeof estrategias !== "string" && todas.length > 0;
  const conNovedad = lista.filter((e) => e.estado === "jugando" && novedadDe(e.id)).length;
  const sp = jornadaObj ? jornadaObj.jornada.sp_rentabilidad : null;
  const hasta = jornadaObj ? jornadaObj.hasta ?? jornadaObj.jornada.dia_fin : null;

  let contenido;
  if (fallo || typeof estrategias === "string") {
    contenido = (
      <div className="mi-vacio-app" role="alert">
        <h2>{t("mias_error_t")}</h2>
        <p>{typeof estrategias === "string" ? estrategias : t("mias_error_texto")}</p>
        <button type="button" className="mi-boton-pri" onClick={refrescar}>{t("mias_reintentar")}</button>
      </div>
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
    const colorSel = sel ? tinteEscudo(sel.escudo) : null;

    contenido = (
      <div className="mi-desk">
        <div className="mi-desk-barra">
          {selectorVistaDesk}
          <SegmentoLiga
            className="mi-filtro-desk"
            etiquetaGrupo={t("mias_filtro_aria")}
            valor={filtro}
            opciones={opcionesFiltro}
            onChange={cambiarFiltro}
          />
          <div className="mi-desk-meta">
            <span>{t("strategies_count", { count: todas.length })}</span>
            {conNovedad > 0 && <b>{t("strategies_with_news", { count: conNovedad })}</b>}
            {sp != null && (
              <span className="num">{t("mias_sp_este_mes", { sp: porcentaje(Number(sp), 1, locale) })}</span>
            )}
          </div>
        </div>

        {filtradas.length === 0 && filtro !== "todas" ? (
          <div className="mi-filtro-vacio">
            <h2>{t(FILTRO_VACIO[filtro][0])}</h2>
            <p>{t(FILTRO_VACIO[filtro][1])}</p>
          </div>
        ) : (
          <div className="mi-md">
            <section className="mi-maestro" aria-label={t("mias_lista_aria")}>
              <div className="mi-maestro-cab" aria-hidden="true">
                <span>{t("strategies_strategy")}</span>
                <span className="num der">{t("league_modo_vs")}</span>
                <span className="num der">{t("league_orden_rentabilidad")}</span>
              </div>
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
                        onPointerEnter={() => { if (el.estado !== "borr") precargarFicha(el.id); }}
                        onClick={() => irAPagina(idx)}
                      >
                        <span className="mi-maestro-izq">
                          <Escudo valor={el.escudo} baldosa tamano={38} etiqueta={t("strategies_crest", { name: el.nombre })} />
                          <span className="mi-maestro-txt">
                            <b>{el.nombre}</b>
                            <small className={subExtra ? "nuevo" : undefined}>{subExtra ?? estadoTextoCorto(el)}</small>
                          </span>
                        </span>
                        <span className={`mi-maestro-num num der${claseVs ? ` ${claseVs}` : ""}`}>
                          {vs != null ? signo(vs, 1, locale) : "-"}
                        </span>
                        <span className="mi-maestro-num num der">
                          {rent != null ? porcentaje(rent, 1, locale) : "-"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {hayJugando && hasta && (
                <p className="mi-maestro-pie">{t("mias_pie_cierres", { date: fecha(hasta, new Date(), locale) })}</p>
              )}
            </section>

            {sel && accSel && (
              <section
                className="mi-detalle"
                aria-label={t("mias_detalle_aria", { nombre: sel.nombre })}
                style={colorSel ? ({ "--mi-halo": colorSel } as React.CSSProperties) : undefined}
              >
                <div className="mi-detalle-halo" aria-hidden="true" />
                {sel.estado === "jug" ? (
                  <PaginaJugando
                    elemento={sel}
                    cercana
                    periodo={periodo}
                    alCambiarPeriodo={alternarPeriodo}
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
                    elemento={sel}
                    cercana
                    catalogo={catalogoObj}
                    proximaNumero={portadaObj?.proxima?.numero ?? null}
                    proximaDiaInicio={portadaObj?.proxima?.dia_inicio ?? null}
                    proximaCierre={portadaObj?.proxima?.cierre_inscripcion ?? null}
                    ocupada={ocupada === sel.id}
                    acciones={accSel}
                    escritorio
                  />
                )}
              </section>
            )}
          </div>
        )}
      </div>
    );
  } else if (filtradas.length === 0 && filtro !== "todas") {
    contenido = (
      <div className="mi-filtro-vacio">
        <h2>{t(FILTRO_VACIO[filtro][0])}</h2>
        <p>{t(FILTRO_VACIO[filtro][1])}</p>
      </div>
    );
  } else {
    contenido = (
      <div className="mi-movil">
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
                    periodo={periodo}
                    alCambiarPeriodo={alternarPeriodo}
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
                    catalogo={catalogoObj}
                    proximaNumero={portadaObj?.proxima?.numero ?? null}
                    proximaDiaInicio={portadaObj?.proxima?.dia_inicio ?? null}
                    proximaCierre={portadaObj?.proxima?.cierre_inscripcion ?? null}
                    ocupada={ocupada === el.id}
                    acciones={acc}
                  />
                )}
              </div>
            );
          })}
        </div>

        {filtradas.length > 1 && (
          <div className="mi-indicador" aria-label={t("mias_pagina_de", { actual: paginaSegura + 1, total: filtradas.length })}>
            {filtradas.map((el, i) => (
              <button
                key={el.id}
                type="button"
                className={`mi-punto${i === paginaSegura ? " activo" : ""}`}
                aria-label={t("mias_ir_pagina", { nombre: el.nombre })}
                aria-current={i === paginaSegura ? "page" : undefined}
                onClick={() => irAPagina(i)}
              />
            ))}
          </div>
        )}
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
        selectorVista={escritorio ? selectorVistaDesk : undefined}
        onAbrirNuevo={() => setCrearSeguimiento(true)}
        carteraInicial={searchParams.get("cartera")}
        listaInicial={searchParams.get("lista")}
        onSeleccionCambio={alSeleccionSeguimiento}
      />
    );
  }

  const estrategiasConBarra = listo && !fallo && typeof estrategias !== "string" && todas.length > 0;
  if (escritorio && vista === "estrategias" && !estrategiasConBarra) {
    contenido = (
      <div className="mi-desk">
        <div className="mi-desk-barra">{selectorVistaDesk}</div>
        {contenido}
      </div>
    );
  }

  return (
    <main className="scroll lv-pagina mi">
      {colorHalo && (
        <div className="mi-halo" style={{ "--mi-halo": colorHalo } as React.CSSProperties} aria-hidden="true" />
      )}
      <CabeceraApp
        titulo={t("mias_titulo")}
        derecha={escritorio ? (
          <button
            type="button"
            className="mi-nueva-btn"
            onClick={() => (vista === "seguimiento" ? setCrearSeguimiento(true) : router.push("/crear"))}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
              strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>{t(vista === "seguimiento" ? "seguimiento_nueva" : "mias_nueva")}</span>
          </button>
        ) : (
          <button
            type="button"
            className="mi-crear"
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
      {!escritorio && dentro && (
        <SegmentoLiga
          className="mi-filtro"
          etiquetaGrupo={t("seguimiento_vista_aria")}
          valor={vista}
          opciones={opcionesVista}
          onChange={cambiarVista}
        />
      )}
      {!escritorio && vista === "estrategias" && mostrarFiltro && (
        <SegmentoLiga
          className="mi-filtro"
          etiquetaGrupo={t("mias_filtro_aria")}
          valor={filtro}
          opciones={opcionesFiltro}
          onChange={cambiarFiltro}
        />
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
