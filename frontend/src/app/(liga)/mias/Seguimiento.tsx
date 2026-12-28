"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { useConfirmar } from "@/components/Confirmar";
import type { Estrategia } from "@/lib/liga/api";
import { invalidar, useCache } from "@/lib/liga/cache";
import {
  abrirCapaOSustituirHoja,
  buscarCapa,
  cerrarCapaPrefijo,
  empujarCapa,
  prepararNavegacionDesdeHoja,
  reemplazarCima,
  suscribirCapas,
} from "@/lib/liga/capas";
import { VistaEmpresaLista, VistaPosicionEmpresa, type PaginaPosicion } from "./EmpresaSeguimiento";
import {
  HojaAddPosicion,
  HojaAnadirEmpresa,
  HojaCartera,
  HojaComparar,
  HojaCrear,
  HojaEditarCompra,
  HojaImportar,
  HojaLista,
  HojaMovimiento,
} from "./HojasSeguimiento";
import { nombreEmpresaCorto, useNombresEmpresas } from "./nombres";
import {
  DetalleCartera,
  DetalleCoincidencias,
  DetalleLista,
  DetallePosicion,
  ListaSeguimiento,
  type CoinResumen,
  type Seleccion,
} from "./SeguimientoVistas";
import { EsqueletoLista } from "./PaginaMias";
import { ErrorLiga } from "../_ui/ErrorLiga";
import { Hoja } from "../_ui/Hoja";
import { tokenSesion } from "@/lib/liga/supabase";
import {
  borrarCartera,
  borrarLista,
  borrarMovimiento,
  borrarMovimientoKeepalive,
  getCoincidencias,
  getDetalleCartera,
  getResumenSeguimiento,
  getSerieCartera,
  quitarItem,
  quitarItemKeepalive,
  PERIODOS_SERIE,
  type CarteraDetalle,
  type CarteraResumen,
  type Coincidencias,
  type Compra,
  type ListaResumen,
  type PeriodoSerie,
  type SeguimientoResumen,
  type SerieCartera,
} from "./seguimientoApi";
import { posicionSinMovimientos, precioActual } from "./seguimientoModelo";
import "../ficha/[id]/ficha.css";

/** Borrado aplazado: la fila ya colapsó en pantalla pero el DELETE aún no ha salido. */
type BorradoPendiente =
  | { vez: number; tipo: "empresa"; listaId: string; ticker: string; nombre: string; fase: "colapsando" | "oculto" | "enviando" }
  | { vez: number; tipo: "compra"; carteraId: string; compraId: string; tipoMov?: string; fase: "colapsando" | "oculto" | "enviando" };

const DURACION_COLAPSO = 280;
const PLAZO_DESHACER = 5000;

function movimientoReducido(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Aviso del borrado pendiente: se anuncia solo, el botón recibe el foco y dura el plazo. */
function AvisoDeshacer({ texto, alDeshacer }: { texto: string; alDeshacer: () => void }) {
  const t = useTranslations();
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="sg-deshacer" role="status" aria-live="polite">
      <span>{texto}</span>
      <button type="button" ref={ref} onClick={alDeshacer}>{t("seguimiento_deshacer")}</button>
      <span className="sg-deshacer-bar" aria-hidden="true" />
    </div>
  );
}

function esResumen(valor: unknown): valor is SeguimientoResumen {
  return typeof valor === "object" && valor !== null && "carteras" in valor && "listas" in valor;
}

function esDetalle(valor: unknown): valor is CarteraDetalle {
  return typeof valor === "object" && valor !== null && "posiciones" in valor && "nombre" in valor;
}

function esSerie(valor: unknown): valor is SerieCartera {
  return typeof valor === "object" && valor !== null && "c" in valor && "s" in valor;
}

export type VistaSeguimientoProps = {
  escritorio: boolean;
  estrategias: readonly Estrategia[];
  avisar: (texto: string, error?: boolean) => void;
  abrirNuevo: boolean;
  onCerrarNuevo: () => void;
  selectorVista?: ReactNode;
  onAbrirNuevo?: () => void;
  carteraInicial?: string | null;
  listaInicial?: string | null;
  onSeleccionCambio?: (seleccion: Seleccion | null) => void;
};

export function VistaSeguimiento({
  escritorio, estrategias, avisar, abrirNuevo, onCerrarNuevo, selectorVista,
  onAbrirNuevo, carteraInicial, listaInicial, onSeleccionCambio,
}: VistaSeguimientoProps) {
  const t = useTranslations();
  const { confirmar, dialogo } = useConfirmar();

  const resumenHook = useCache<SeguimientoResumen | string>(
    "seguimiento:resumen", getResumenSeguimiento, 120_000,
  );
  const resumen = esResumen(resumenHook.datos) ? resumenHook.datos : null;
  const carteras = resumen?.carteras ?? [];
  const listas = resumen?.listas ?? [];

  const [seleccion, setSeleccion] = useState<Seleccion | null>(() => (
    carteraInicial ? { tipo: "cartera", id: carteraInicial }
      : listaInicial ? { tipo: "lista", id: listaInicial }
        : null
  ));
  const [posicionTicker, setPosicionTicker] = useState<string | null>(null);
  const [empresaListaTicker, setEmpresaListaTicker] = useState<string | null>(null);
  const [paginaPos, setPaginaPos] = useState<PaginaPosicion>(0);
  const [periodo, setPeriodo] = useState<PeriodoSerie>("dia");
  const [modoPos, setModoPos] = useState<"diario" | "total">("diario");
  // Cada cartera o lista se abre en 1D y Diario, se llegue tocando, con atrás o por un enlace.
  const claveSeleccion = seleccion ? `${seleccion.tipo}:${seleccion.id}` : "";
  const [clavePrevia, setClavePrevia] = useState(claveSeleccion);
  if (clavePrevia !== claveSeleccion) {
    setClavePrevia(claveSeleccion);
    setPeriodo("dia");
    setModoPos("diario");
  }
  const montado = useSyncExternalStore(() => () => undefined, () => true, () => false);
  const [crearLocal, setCrearLocal] = useState(false);
  const [pasarTicker, setPasarTicker] = useState<string | null>(null);
  const [hojaEmpresa, setHojaEmpresa] = useState<string | null>(null);
  const [hojaCrear, setHojaCrear] = useState<"cartera" | "lista" | "importar" | null>(null);
  const [hojaCartera, setHojaCartera] = useState(false);
  const [hojaLista, setHojaLista] = useState(false);
  const [hojaComparar, setHojaComparar] = useState(false);
  const [hojaAddPosicion, setHojaAddPosicion] = useState(false);
  const [verCoincidencias, setVerCoincidencias] = useState(false);
  const [hojaAddCompra, setHojaAddCompra] = useState(false);
  const [hojaAddEmpresa, setHojaAddEmpresa] = useState(false);
  const [hojaEditarCompra, setHojaEditarCompra] = useState<Compra | null>(null);
  const [pendiente, setPendiente] = useState<BorradoPendiente | null>(null);
  const [enCurso, setEnCurso] = useState<BorradoPendiente[]>([]);
  const pendienteRef = useRef<BorradoPendiente | null>(null);
  const enCursoRef = useRef<BorradoPendiente[]>([]);
  const enviadosRef = useRef<Set<number>>(new Set());
  const vivoRef = useRef(true);
  const temporizadorRef = useRef<number | null>(null);
  const temporizadorColapsoRef = useRef<number | null>(null);
  const tokenRef = useRef<string | null>(null);
  const vezRef = useRef(0);
  const [ultimoDetalle, setUltimoDetalle] = useState<{ id: string; detalle: CarteraDetalle } | null>(null);
  const [ultimaSerie, setUltimaSerie] = useState<{ carteraId: string; clave: string; serie: SerieCartera } | null>(null);

  const seleccionValida: Seleccion | null = seleccion
    ? (seleccion.tipo === "cartera"
      ? (carteras.some((c) => c.id === seleccion.id) ? seleccion : null)
      : (listas.some((l) => l.id === seleccion.id) ? seleccion : null))
    : null;
  const primera: Seleccion | null = carteras.length > 0
    ? { tipo: "cartera", id: carteras[0]!.id }
    : listas.length > 0
      ? { tipo: "lista", id: listas[0]!.id }
      : null;
  const activa = escritorio ? (seleccionValida ?? primera) : seleccionValida;
  const carteraActiva = activa?.tipo === "cartera" ? carteras.find((c) => c.id === activa.id) ?? null : null;
  const listaActiva = activa?.tipo === "lista" ? listas.find((l) => l.id === activa.id) ?? null : null;
  const carteraId = activa?.tipo === "cartera" ? activa.id : null;

  const detalleHook = useCache<CarteraDetalle | string>(
    carteraId ? `seguimiento:cartera:${carteraId}` : null,
    (senal) => getDetalleCartera(carteraId as string, senal),
    120_000,
  );
  // En total la serie ya viene en el detalle: solo se pide la de semana o la del mes.
  const serieHook = useCache<SerieCartera | string>(
    carteraId && periodo !== "total" ? `seguimiento:serie:${carteraId}:${periodo}` : null,
    (senal) => getSerieCartera(carteraId as string, periodo, senal),
    120_000,
  );
  const coincHook = useCache<Coincidencias | string>(
    carteraId && carteraActiva?.estrategia_id ? `seguimiento:coin:${carteraId}` : null,
    (senal) => getCoincidencias(carteraId as string, senal),
    120_000,
  );
  const coincDatos = coincHook.datos && typeof coincHook.datos === "object"
    && "compartidas" in coincHook.datos ? coincHook.datos : null;
  const coinResumen: CoinResumen | null = coincDatos?.estrategia_id ? {
    compartidas: coincDatos.compartidas.length,
    soloTuya: coincDatos.solo_tuya.length,
    soloEstrategia: coincDatos.solo_estrategia.length,
  } : null;
  const detalle = esDetalle(detalleHook.datos) ? detalleHook.datos : null;
  const serie = esSerie(serieHook.datos) ? serieHook.datos : null;
  if (detalle && carteraId && ultimoDetalle?.detalle !== detalle) {
    setUltimoDetalle({ id: carteraId, detalle });
  }
  if (serie && carteraId && ultimaSerie?.serie !== serie) {
    setUltimaSerie({ carteraId, clave: `${carteraId}:${periodo}`, serie });
  }
  // Lo que se ve se queda atenuado mientras carga otro periodo; si falla se ensena el error.
  const detalleVisible = detalle
    ?? (detalleHook.cargando && ultimoDetalle?.id === carteraId
      ? ultimoDetalle.detalle
      : null);
  const serieError = periodo !== "total" && (serieHook.fallo || typeof serieHook.datos === "string")
    && serie === null
    ? (typeof serieHook.datos === "string" && serieHook.datos ? serieHook.datos : t("seguimiento_curva_error"))
    : null;
  const serieActual = periodo === "total" ? (detalleVisible?.serie ?? null) : serie;
  const serieCargando = periodo !== "total" && !serieError && serie === null && serieHook.cargando;
  const serieVisible = serieError
    ? null
    : (serieActual
      ?? (serieCargando && ultimaSerie?.carteraId === carteraId
        ? ultimaSerie.serie
        : null));
  const detalleError = (detalleHook.fallo || typeof detalleHook.datos === "string")
    && detalle === null && detalleVisible === null
    ? (typeof detalleHook.datos === "string" ? detalleHook.datos : t("mias_error_texto"))
    : null;

  // En móvil cada pantalla abre arriba y volver devuelve la anterior donde estaba.
  const claveVista = !activa ? "lista"
    : empresaListaTicker ? `emp:${empresaListaTicker}`
      : posicionTicker ? `pos:${posicionTicker}`
        : verCoincidencias ? "coin" : `${activa.tipo}:${activa.id}`;
  const claveRef = useRef(claveVista);
  const alturasRef = useRef(new Map<string, number>());
  const guardarAltura = () => { alturasRef.current.set(claveRef.current, window.scrollY); };
  useLayoutEffect(() => {
    if (escritorio || claveRef.current === claveVista) return;
    claveRef.current = claveVista;
    window.scrollTo(0, alturasRef.current.get(claveVista) ?? 0);
    alturasRef.current.delete(claveVista);
  }, [claveVista, escritorio]);

  const nombresApi: Record<string, string> = {};
  for (const cartera of carteras) {
    for (const p of cartera.posiciones ?? []) {
      const ext = p as { corto?: string | null; nombre?: string | null };
      if (ext.corto || ext.nombre) nombresApi[p.ticker.toUpperCase()] = nombreEmpresaCorto(ext.corto, ext.nombre, p.ticker);
    }
  }
  if (detalleVisible) {
    for (const p of detalleVisible.posiciones) {
      const ext = p as { corto?: string | null; nombre?: string | null };
      if (ext.corto || ext.nombre) nombresApi[p.ticker.toUpperCase()] = nombreEmpresaCorto(ext.corto, ext.nombre, p.ticker);
    }
  }
  if (listaActiva) {
    for (const p of listaActiva.precios ?? []) {
      const ext = p as { corto?: string | null; nombre?: string | null };
      if (ext.corto || ext.nombre) nombresApi[p.ticker.toUpperCase()] = nombreEmpresaCorto(ext.corto, ext.nombre, p.ticker);
    }
  }
  const tickersNombres: string[] = [];
  if (detalleVisible) {
    for (const p of detalleVisible.posiciones) {
      if (!nombresApi[p.ticker.toUpperCase()]) tickersNombres.push(p.ticker);
    }
  }
  if (listaActiva) {
    tickersNombres.push(...listaActiva.items.filter(
      (ticker) => !nombresApi[ticker.toUpperCase()],
    ));
  }
  if (posicionTicker && !nombresApi[posicionTicker.toUpperCase()]) {
    tickersNombres.push(posicionTicker);
  }
  if (empresaListaTicker && !nombresApi[empresaListaTicker.toUpperCase()]) {
    tickersNombres.push(empresaListaTicker);
  }
  const nombresBuscados = useNombresEmpresas(tickersNombres);
  const nombres = { ...nombresBuscados, ...nombresApi };

  const estrategiaEnlazada = carteraActiva?.estrategia_id
    ? estrategias.find((e) => e.id === carteraActiva.estrategia_id) ?? null
    : null;
  const horaConsulta = carteraActiva
    ? (detalle?.hora_consulta ?? resumen?.hora_consulta ?? "")
    : (resumen?.hora_consulta ?? "");

  const refrescarCartera = () => {
    // La serie de semana o mes puede quedar en caché sin hook montado (periodo Total):
    // se invalida siempre, no solo cuando se está viendo.
    if (carteraId) {
      invalidar(
        ...PERIODOS_SERIE.map((p) => `seguimiento:serie:${carteraId}:${p}`),
        `seguimiento:coin:${carteraId}`,
      );
    }
    detalleHook.refrescar();
    serieHook.refrescar();
    coincHook.refrescar();
    resumenHook.refrescar();
  };

  const refrescarTodo = () => {
    resumenHook.refrescar();
  };

  // Borrados con deshacer: el DELETE sale a los 5 s, al empezar otro borrado, al salir de la
  // vista o al cerrar u ocultar la pestaña. Deshacer no envía nada y la fila vuelve tal cual.
  const fijarPendiente = (p: BorradoPendiente | null) => {
    pendienteRef.current = p;
    setPendiente(p);
  };
  const limpiarTemporizadores = () => {
    if (temporizadorRef.current !== null) window.clearTimeout(temporizadorRef.current);
    if (temporizadorColapsoRef.current !== null) window.clearTimeout(temporizadorColapsoRef.current);
    temporizadorRef.current = null;
    temporizadorColapsoRef.current = null;
  };

  // Lo enviado pasa a su propia lista hasta responder: la caché aún puede traer la fila vieja.
  const fijarEnCurso = (siguiente: BorradoPendiente[]) => {
    enCursoRef.current = siguiente;
    setEnCurso(siguiente);
  };
  const marcarEnviando = (p: BorradoPendiente): boolean => {
    if (enviadosRef.current.has(p.vez) || pendienteRef.current?.vez !== p.vez) return false;
    enviadosRef.current.add(p.vez);
    limpiarTemporizadores();
    fijarPendiente(null);
    fijarEnCurso([...enCursoRef.current, { ...p, fase: "enviando" }]);
    return true;
  };
  const terminarEnvio = (p: BorradoPendiente, error: string | null) => {
    enviadosRef.current.delete(p.vez);
    fijarEnCurso(enCursoRef.current.filter((b) => b.vez !== p.vez));
    if (error) {
      if (vivoRef.current) avisar(error, true);
      return;
    }
    // Se invalidan las claves del borrado, no las de la vista actual: pudo cambiar entretanto.
    if (p.tipo === "empresa") {
      // Quitar de una lista no toca carteras, pero sus series y coincidencias se refrescan igual.
      const claves = ["seguimiento:resumen"];
      for (const cartera of resumen?.carteras ?? []) {
        claves.push(
          ...PERIODOS_SERIE.map((per) => `seguimiento:serie:${cartera.id}:${per}`),
          `seguimiento:coin:${cartera.id}`,
        );
      }
      invalidar(...claves);
      if (vivoRef.current) avisar(t("seguimiento_empresa_quitada"));
    } else {
      invalidar(
        `seguimiento:cartera:${p.carteraId}`,
        ...PERIODOS_SERIE.map((per) => `seguimiento:serie:${p.carteraId}:${per}`),
        `seguimiento:coin:${p.carteraId}`,
        "seguimiento:resumen",
      );
      if (vivoRef.current) {
        avisar(t(p.tipoMov && p.tipoMov !== "compra"
          ? "seguimiento_movimiento_eliminado"
          : "seguimiento_compra_eliminada"));
      }
    }
  };

  const enviarPendiente = async (p: BorradoPendiente) => {
    if (!marcarEnviando(p)) return;
    let error: string | null = null;
    try {
      const r = p.tipo === "empresa"
        ? await quitarItem(p.listaId, p.ticker)
        : await borrarMovimiento(p.carteraId, p.compraId);
      if (typeof r === "string") error = r;
      else if (!r.ok) error = t("seguimiento_error_generico");
    } catch {
      error = t("seguimiento_error_generico");
    }
    terminarEnvio(p, error);
  };

  const enviarPendienteKeepalive = (p: BorradoPendiente): Promise<void> => {
    if (!marcarEnviando(p)) return Promise.resolve();
    // Con la pestaña cerrándose no da tiempo a pedir la sesión: se usa la ya conocida.
    const enviar = (token: string | null): Promise<Response> => (p.tipo === "empresa"
      ? quitarItemKeepalive(p.listaId, p.ticker, token)
      : borrarMovimientoKeepalive(p.carteraId, p.compraId, token));
    const promesa = tokenRef.current
      ? enviar(tokenRef.current)
      : tokenSesion().then((s) => enviar(s?.token ?? null)).catch(() => enviar(null));
    return promesa
      .then((res) => terminarEnvio(p, res.ok ? null : t("seguimiento_error_generico")))
      .catch(() => terminarEnvio(p, t("seguimiento_error_generico")));
  };
  const enviarKeepaliveRef = useRef(enviarPendienteKeepalive);
  useEffect(() => { enviarKeepaliveRef.current = enviarPendienteKeepalive; });

  useEffect(() => {
    vivoRef.current = true;
    return () => { vivoRef.current = false; };
  }, []);

  useEffect(() => {
    const alSalir = () => {
      const p = pendienteRef.current;
      if (p) void enviarKeepaliveRef.current(p);
    };
    const alCambiarVisibilidad = () => {
      if (document.visibilityState === "hidden") alSalir();
    };
    window.addEventListener("pagehide", alSalir);
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    return () => {
      alSalir();
      vivoRef.current = false;
      window.removeEventListener("pagehide", alSalir);
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
  }, []);

  // El anterior sale sin esperar su respuesta: este colapsa ya y aquel sigue oculto en curso.
  const empezarBorrado = (
    datos: { tipo: "empresa"; listaId: string; ticker: string; nombre: string }
    | { tipo: "compra"; carteraId: string; compraId: string; tipoMov?: string },
  ) => {
    const anterior = pendienteRef.current;
    if (anterior) void enviarPendiente(anterior);
    vezRef.current += 1;
    const nuevo: BorradoPendiente = { ...datos, vez: vezRef.current, fase: "colapsando" };
    limpiarTemporizadores();
    fijarPendiente(nuevo);
    void tokenSesion().then((s) => { if (s) tokenRef.current = s.token; }).catch(() => {});
    temporizadorColapsoRef.current = window.setTimeout(() => {
      if (pendienteRef.current?.vez === nuevo.vez) fijarPendiente({ ...nuevo, fase: "oculto" });
    }, movimientoReducido() ? 0 : DURACION_COLAPSO);
    temporizadorRef.current = window.setTimeout(() => { void enviarPendiente(nuevo); }, PLAZO_DESHACER);
  };

  const deshacerBorrado = () => {
    const p = pendienteRef.current;
    if (!p || p.fase === "enviando") return;
    limpiarTemporizadores();
    fijarPendiente(null);
    const clave = p.tipo === "empresa" ? p.ticker : p.compraId;
    requestAnimationFrame(() => {
      const boton = [...document.querySelectorAll<HTMLButtonElement>("button[data-repone]")]
        .find((b) => b.dataset.repone === clave);
      boton?.focus();
    });
  };

  // Reconstruye cartera/lista, posición, empresa de lista y coincidencias desde URL + pila al cargar o en popstate.
  const sincronizarDesdePila = useCallback((desdePop = false) => {
    const params = new URLSearchParams(window.location.search);
    const urlEmp = params.get("empresa");
    const urlPos = params.get("pos");
    const urlTab = params.get("tab") === "empresa" ? 1 : 0;
    if (escritorio) {
      setEmpresaListaTicker(urlEmp ? urlEmp.toUpperCase() : null);
      setPosicionTicker(urlPos ? urlPos.toUpperCase() : null);
      setPaginaPos(urlTab as PaginaPosicion);
      return;
    }
    const pos = buscarCapa("seg:pos:");
    const emp = buscarCapa("seg:emp:");
    const nextPos = pos ? pos.slice("seg:pos:".length) : (desdePop ? null : urlPos?.toUpperCase() ?? null);
    const nextEmp = emp ? emp.slice("seg:emp:".length) : (desdePop ? null : urlEmp?.toUpperCase() ?? null);
    setPosicionTicker(nextPos);
    setEmpresaListaTicker(nextEmp);
    setPaginaPos(urlTab as PaginaPosicion);
    setVerCoincidencias(buscarCapa("seg:coin") !== null);
    const selCartera = buscarCapa("seg:cartera:");
    const selLista = buscarCapa("seg:lista:");
    const urlCartera = params.get("cartera") ?? (desdePop ? null : carteraInicial ?? null);
    const urlLista = params.get("lista") ?? (desdePop ? null : listaInicial ?? null);
    if (selCartera) {
      setSeleccion({ tipo: "cartera", id: selCartera.slice("seg:cartera:".length) });
    } else if (selLista) {
      setSeleccion({ tipo: "lista", id: selLista.slice("seg:lista:".length) });
    } else if (urlCartera) {
      setSeleccion({ tipo: "cartera", id: urlCartera });
    } else if (urlLista) {
      setSeleccion({ tipo: "lista", id: urlLista });
    } else {
      setSeleccion(null);
    }
  }, [escritorio, carteraInicial, listaInicial]);

  useEffect(() => {
    let vivo = true;
    queueMicrotask(() => { if (vivo) sincronizarDesdePila(false); });
    const quitar = suscribirCapas(() => sincronizarDesdePila(true));
    return () => {
      vivo = false;
      quitar();
    };
  }, [sincronizarDesdePila]);

  // Tocar Mías en la barra o atrás/adelante cambia la URL sin pasar por seleccionar():
  // la selección se resincroniza con la dirección y las subpantallas con la pila.
  const inicialUrlRef = useRef(`${carteraInicial ?? ""}|${listaInicial ?? ""}`);
  useEffect(() => {
    const clave = `${carteraInicial ?? ""}|${listaInicial ?? ""}`;
    if (inicialUrlRef.current === clave) return;
    inicialUrlRef.current = clave;
    let vivo = true;
    queueMicrotask(() => {
      if (!vivo) return;
      setHojaEmpresa(null);
      if (!escritorio) {
        sincronizarDesdePila(false);
        return;
      }
      setVerCoincidencias(false);
      setPosicionTicker(null);
      setEmpresaListaTicker(null);
      setPaginaPos(0);
      setSeleccion(carteraInicial
        ? { tipo: "cartera", id: carteraInicial }
        : listaInicial
          ? { tipo: "lista", id: listaInicial }
          : null);
    });
    return () => { vivo = false; };
  }, [carteraInicial, listaInicial, escritorio, sincronizarDesdePila]);

  const seleccionar = (tipo: "cartera" | "lista", id: string) => {
    const p = pendienteRef.current;
    if (p) void enviarPendienteKeepalive(p);
    const siguiente: Seleccion = { tipo, id };
    guardarAltura();
    setHojaEmpresa(null);
    setEmpresaListaTicker(null);
    setPaginaPos(0);
    setSeleccion(siguiente);
    if (escritorio) {
      onSeleccionCambio?.(siguiente);
    } else {
      const q = new URLSearchParams(window.location.search);
      q.set("vista", "seguimiento");
      q.delete("cartera");
      q.delete("lista");
      q.delete("empresa");
      q.delete("pos");
      q.delete("tab");
      q.set(tipo, id);
      const url = `${window.location.pathname}?${q.toString()}`;
      abrirCapaOSustituirHoja(`seg:${tipo}:${id}`, url);
    }
    setPosicionTicker(null);
    setVerCoincidencias(false);
  };

  const volverLista = () => {
    const p = pendienteRef.current;
    if (p) void enviarPendienteKeepalive(p);
    setPosicionTicker(null);
    setEmpresaListaTicker(null);
    setPaginaPos(0);
    setVerCoincidencias(false);
    if (!escritorio && (cerrarCapaPrefijo("seg:cartera:") || cerrarCapaPrefijo("seg:lista:"))) {
      return;
    }
    setSeleccion(null);
    onSeleccionCambio?.(null);
  };

  const abrirCrear = () => {
    if (onAbrirNuevo) onAbrirNuevo();
    else setCrearLocal(true);
  };

  const alCerrarHojaYRefrescar = () => {
    refrescarTodo();
  };

  const guardarCartera = (id: string) => {
    refrescarTodo();
    seleccionar("cartera", id);
  };

  const guardarLista = (id: string) => {
    refrescarTodo();
    seleccionar("lista", id);
  };

  const eliminarCartera = async (cartera: CarteraResumen) => {
    const ok = await confirmar({
      titulo: t("seguimiento_borrar_t", { nombre: cartera.nombre }),
      texto: t("seguimiento_borrar_d"),
      aceptar: t("seguimiento_eliminar_cartera"),
      peligro: true,
    });
    if (!ok) return;
    const r = await borrarCartera(cartera.id);
    if (typeof r === "string") {
      avisar(r, true);
      return;
    }
    avisar(t("seguimiento_cartera_eliminada"));
    setHojaCartera(false);
    setSeleccion(null);
    onSeleccionCambio?.(null);
    invalidar(
      `seguimiento:cartera:${cartera.id}`,
      ...PERIODOS_SERIE.map((p) => `seguimiento:serie:${cartera.id}:${p}`),
      `seguimiento:coin:${cartera.id}`,
    );
    setPosicionTicker(null);
    refrescarTodo();
  };

  const eliminarLista = async (lista: ListaResumen) => {
    const ok = await confirmar({
      titulo: t("seguimiento_borrar_t", { nombre: lista.nombre }),
      texto: t("seguimiento_borrar_d"),
      aceptar: t("seguimiento_eliminar_lista"),
      peligro: true,
    });
    if (!ok) return;
    const r = await borrarLista(lista.id);
    if (typeof r === "string") {
      avisar(r, true);
      return;
    }
    avisar(t("seguimiento_lista_eliminada"));
    setHojaLista(false);
    setSeleccion(null);
    onSeleccionCambio?.(null);
    setPosicionTicker(null);
    refrescarTodo();
  };

  const eliminarMovimiento = (movimiento: Compra) => {
    if (!carteraId) return;
    setHojaEditarCompra(null);
    void empezarBorrado({
      tipo: "compra", carteraId, compraId: movimiento.id,
      tipoMov: movimiento.tipo ?? "compra",
    });
  };

  const quitarEmpresa = (ticker: string) => {
    if (!listaActiva) return;
    if (empresaListaTicker === ticker) {
      setHojaEmpresa(null);
      setEmpresaListaTicker(null);
      const url = urlConParams((q) => { q.delete("empresa"); });
      if (!escritorio) {
        if (!cerrarCapaPrefijo("seg:emp:")) {
          reemplazarCima(`seg:lista:${listaActiva.id}`, url);
        }
      } else {
        prepararNavegacionDesdeHoja();
        window.history.replaceState(window.history.state, "", url);
      }
    }
    void empezarBorrado({
      tipo: "empresa", listaId: listaActiva.id, ticker, nombre: nombres[ticker] ?? ticker,
    });
  };

  const importada = (nuevoId: string) => {
    // El detalle de esa cartera puede estar cacheado de antes: se invalida al momento.
    invalidar(
      `seguimiento:cartera:${nuevoId}`,
      ...PERIODOS_SERIE.map((p) => `seguimiento:serie:${nuevoId}:${p}`),
      `seguimiento:coin:${nuevoId}`,
    );
    refrescarTodo();
    seleccionar("cartera", nuevoId);
  };

  const urlConParams = (mutar: (q: URLSearchParams) => void) => {
    const q = new URLSearchParams(window.location.search);
    q.set("vista", "seguimiento");
    mutar(q);
    return `${window.location.pathname}?${q.toString()}`;
  };

  const abrirEmpresaLista = (ticker: string) => {
    const tk = ticker.toUpperCase();
    guardarAltura();
    const url = urlConParams((q) => {
      if (listaActiva) q.set("lista", listaActiva.id);
      q.delete("pos");
      q.delete("tab");
      q.set("empresa", tk);
    });
    if (!escritorio) empujarCapa(`seg:emp:${tk}`, url);
    else window.history.replaceState(window.history.state, "", url);
    setEmpresaListaTicker(tk);
  };

  const volverDeEmpresaLista = () => {
    setHojaEmpresa(null);
    if (!escritorio && cerrarCapaPrefijo("seg:emp:")) return;
    setEmpresaListaTicker(null);
    const url = urlConParams((q) => { q.delete("empresa"); });
    if (escritorio) window.history.replaceState(window.history.state, "", url);
    else reemplazarCima(listaActiva ? `seg:lista:${listaActiva.id}` : null, url);
  };

  const abrirPosicion = (ticker: string) => {
    const tk = ticker.toUpperCase();
    guardarAltura();
    setPaginaPos(0);
    const url = urlConParams((q) => {
      if (carteraActiva) q.set("cartera", carteraActiva.id);
      q.delete("empresa");
      q.delete("tab");
      q.set("pos", tk);
    });
    if (!escritorio) empujarCapa(`seg:pos:${tk}`, url);
    else window.history.replaceState(window.history.state, "", url);
    setPosicionTicker(tk);
  };

  const cambiarPaginaPos = (p: PaginaPosicion) => {
    setPaginaPos(p);
    const url = urlConParams((q) => {
      if (p === 1) q.set("tab", "empresa");
      else q.delete("tab");
    });
    if (!escritorio && posicionTicker) reemplazarCima(`seg:pos:${posicionTicker}`, url);
    else window.history.replaceState(window.history.state, "", url);
  };

  const abrirCoincidencias = () => {
    guardarAltura();
    if (!escritorio) {
      empujarCapa("seg:coin");
    }
    setVerCoincidencias(true);
  };

  const volverDePosicion = () => {
    setPaginaPos(0);
    if (!escritorio && cerrarCapaPrefijo("seg:pos:")) return;
    setPosicionTicker(null);
    const url = urlConParams((q) => { q.delete("pos"); q.delete("tab"); });
    if (escritorio) window.history.replaceState(window.history.state, "", url);
    else reemplazarCima(carteraActiva ? `seg:cartera:${carteraActiva.id}` : null, url);
  };

  const volverDeCoincidencias = () => {
    if (!escritorio && cerrarCapaPrefijo("seg:coin")) return;
    setVerCoincidencias(false);
  };

  const posicionSel = posicionTicker && detalleVisible
    ? detalleVisible.posiciones.find((p) => p.ticker === posicionTicker) ?? null
    : null;
  // Ocultan a la vez lo deshacible ya colapsado y lo enviado aún sin respuesta, cada uno en
  // su lista o cartera: la caché vieja no repone ninguna fila mientras tanto.
  const tickersOcultos = new Set<string>();
  if (listaActiva) {
    for (const b of enCurso) {
      if (b.tipo === "empresa" && b.listaId === listaActiva.id) tickersOcultos.add(b.ticker);
    }
    if (pendiente?.tipo === "empresa" && pendiente.fase === "oculto"
      && pendiente.listaId === listaActiva.id) tickersOcultos.add(pendiente.ticker);
  }
  const listaVisible = listaActiva && tickersOcultos.size > 0
    ? {
      ...listaActiva,
      items: listaActiva.items.filter((ticker) => !tickersOcultos.has(ticker)),
      empresas: Math.max(0, listaActiva.items.length
        - listaActiva.items.filter((ticker) => tickersOcultos.has(ticker)).length),
    }
    : listaActiva;
  const comprasOcultas = new Set<string>();
  if (carteraActiva) {
    for (const b of enCurso) {
      if (b.tipo === "compra" && b.carteraId === carteraActiva.id) comprasOcultas.add(b.compraId);
    }
    if (pendiente?.tipo === "compra" && pendiente.fase === "oculto"
      && pendiente.carteraId === carteraActiva.id) comprasOcultas.add(pendiente.compraId);
  }
  const posicionVisible = posicionSel && comprasOcultas.size > 0
    ? posicionSinMovimientos(posicionSel, comprasOcultas)
    : posicionSel;
  const avisoDeshacer = pendiente && pendiente.fase !== "enviando" ? (
    <AvisoDeshacer
      texto={pendiente.tipo === "empresa"
        ? t("seguimiento_empresa_quitada")
        : pendiente.tipo === "compra" && pendiente.tipoMov && pendiente.tipoMov !== "compra"
          ? t("seguimiento_movimiento_eliminado")
          : t("seguimiento_compra_quitada")}
      alDeshacer={deshacerBorrado} />
  ) : null;
  const nombrePosicionSel = posicionTicker
    ? (nombres[posicionTicker] ?? posicionTicker)
    : "";

  const hojas = (
    <>
      {(abrirNuevo || crearLocal) && (
        <HojaCrear
          abierta
          onCerrar={() => { onCerrarNuevo(); setCrearLocal(false); }}
          onElegir={(tipo) => { setCrearLocal(false); setHojaCrear(tipo); }}
        />
      )}
      {(hojaCrear === "cartera" || hojaCartera) && (
        <HojaCartera
          abierta
          onCerrar={() => { setHojaCrear(null); setHojaCartera(false); }}
          estrategias={estrategias}
          cartera={hojaCartera && carteraActiva ? {
            id: carteraActiva.id,
            nombre: carteraActiva.nombre,
            estrategia_id: carteraActiva.estrategia_id,
          } : null}
          onGuardada={(id, nombre) => {
            if (hojaCartera) {
              // Cambiar la estrategia enlazada cambia detalle y serie, no solo el resumen.
              refrescarCartera();
              void nombre;
            } else {
              guardarCartera(id);
            }
          }}
          onEliminar={hojaCartera && carteraActiva ? () => eliminarCartera(carteraActiva) : undefined}
          onAvisar={avisar}
        />
      )}
      {(hojaCrear === "lista" || hojaLista) && (
        <HojaLista
          abierta
          onCerrar={() => { setHojaCrear(null); setHojaLista(false); }}
          lista={hojaLista && listaActiva ? { id: listaActiva.id, nombre: listaActiva.nombre } : null}
          onGuardada={(id, nombre) => {
            if (hojaLista) {
              refrescarTodo();
              void nombre;
            } else {
              guardarLista(id);
            }
          }}
          onEliminar={hojaLista && listaActiva ? () => eliminarLista(listaActiva) : undefined}
          onAvisar={avisar}
        />
      )}
      {hojaComparar && carteraActiva && (
        <HojaComparar
          abierta
          onCerrar={() => setHojaComparar(false)}
          carteraId={carteraActiva.id}
          estrategias={estrategias}
          estrategiaActual={carteraActiva.estrategia_id}
          onGuardada={() => { refrescarCartera(); }}
          onAvisar={avisar}
        />
      )}
      {hojaAddPosicion && carteraActiva && (
        <HojaMovimiento
          abierta
          onCerrar={() => setHojaAddPosicion(false)}
          carteraId={carteraActiva.id}
          posiciones={detalleVisible?.posiciones}
          onAnadida={refrescarCartera}
          onAvisar={avisar}
        />
      )}
      {hojaAddCompra && carteraActiva && posicionTicker && (
        <HojaMovimiento
          abierta
          onCerrar={() => setHojaAddCompra(false)}
          carteraId={carteraActiva.id}
          ticker={posicionTicker}
          nombre={nombrePosicionSel}
          accionesDisponibles={posicionVisible ? Number(posicionVisible.acciones) : null}
          precioMedio={posicionVisible ? Number(posicionVisible.precio_medio) : null}
          onAnadida={refrescarCartera}
          onAvisar={avisar}
        />
      )}
      {hojaEditarCompra && carteraActiva && posicionTicker && (
        <HojaEditarCompra
          abierta
          onCerrar={() => setHojaEditarCompra(null)}
          carteraId={carteraActiva.id}
          ticker={posicionTicker}
          nombre={nombrePosicionSel}
          compra={hojaEditarCompra}
          onGuardada={refrescarCartera}
          onEliminar={() => eliminarMovimiento(hojaEditarCompra)}
          onAvisar={avisar}
        />
      )}
      {hojaAddEmpresa && listaActiva && (
        <HojaAnadirEmpresa
          abierta
          onCerrar={() => setHojaAddEmpresa(false)}
          listaId={listaActiva.id}
          existentes={listaActiva.items}
          onAnadida={alCerrarHojaYRefrescar}
          onAvisar={avisar}
        />
      )}
      {hojaCrear === "importar" && (
        <HojaImportar
          abierta
          onCerrar={() => setHojaCrear(null)}
          carteras={carteras}
          onImportada={importada}
          onAvisar={avisar}
        />
      )}
      {hojaEmpresa && listaActiva && (
        <Hoja abierta titulo={nombres[hojaEmpresa] ?? hojaEmpresa} accion={t("common_listo")}
          onCerrar={() => setHojaEmpresa(null)}>
          <div className="cu sg-form">
            <ul className="cu-grupo">
              <li>
                <button type="button" className="cu-celda sg-pasar"
                  aria-label={`${t("seguimiento_pasar_a_cartera")}: ${nombres[hojaEmpresa] ?? hojaEmpresa}`}
                  onClick={() => { setPasarTicker(hojaEmpresa); setHojaEmpresa(null); }}>
                  {t("seguimiento_pasar_a_cartera")}
                </button>
              </li>
              <li>
                <button type="button" className="cu-celda sg-quita"
                  onClick={() => { setHojaEmpresa(null); quitarEmpresa(hojaEmpresa); }}>
                  {t("seguimiento_quitar_empresa", { nombre: nombres[hojaEmpresa] ?? hojaEmpresa })}
                </button>
              </li>
            </ul>
          </div>
        </Hoja>
      )}
      {pasarTicker && (
        <HojaAddPosicion
          abierta
          onCerrar={() => setPasarTicker(null)}
          carteras={carteras}
          tickerInicial={pasarTicker}
          nombreInicial={nombres[pasarTicker] ?? pasarTicker}
          onAnadida={(cid) => {
            invalidar(
              `seguimiento:cartera:${cid}`,
              ...PERIODOS_SERIE.map((p) => `seguimiento:serie:${cid}:${p}`),
            );
            refrescarTodo();
          }}
          onAvisar={avisar}
        />
      )}
    </>
  );

  // Dentro de main.mi: las reglas de hoja cuelgan de .lg .mi y fuera pierden el estilo.
  const destinoPortal = montado
    ? (document.querySelector(".lg .mi") ?? document.querySelector(".lg") ?? document.body)
    : null;
  const hojasPortal = destinoPortal ? createPortal(hojas, destinoPortal) : hojas;
  const dialogoPortal = destinoPortal ? createPortal(dialogo, destinoPortal) : dialogo;

  const enMarco = (contenido: ReactNode) => (escritorio ? (
    <>
      <div className="mi-desk">
        <div className="mi-maestro">{selectorVista}</div>
        <section className="mi-detalle">{contenido}</section>
      </div>
      {avisoDeshacer}
    </>
  ) : <>{contenido}{avisoDeshacer}</>);

  if (!resumen && !resumenHook.fallo && typeof resumenHook.datos !== "string") {
    if (escritorio) {
      return (
        <div className="mi-desk">
          <div className="mi-maestro">{selectorVista}<EsqueletoLista /></div>
          <div className="mi-detalle mi-esq" role="status" aria-live="polite">
            <span className="sr-only">{t("seguimiento_cargando")}</span>
            <div aria-hidden="true">
              <span className="esqueleto-bloque mi-esq-nombre" />
              <span className="esqueleto-bloque mi-esq-cifra" />
              <span className="esqueleto-bloque mi-esq-curva" />
            </div>
          </div>
        </div>
      );
    }
    return enMarco(
      <div role="status" aria-live="polite">
        <span className="sr-only">{t("seguimiento_cargando")}</span>
        <div aria-hidden="true" className="mi-card sg-bloque">
          <span className="esqueleto-bloque sg-esq-linea" />
          <span className="esqueleto-bloque sg-esq-linea corta" />
          <span className="esqueleto-bloque sg-esq-linea" />
          <span className="esqueleto-bloque sg-esq-linea corta" />
        </div>
      </div>,
    );
  }

  if (!resumen) {
    return enMarco(
      <ErrorLiga
        titulo={t("seguimiento_error_cargar")}
        mensaje={typeof resumenHook.datos === "string" && resumenHook.datos
          ? resumenHook.datos : t("mias_error_texto")}
        accion={{ texto: t("seguimiento_reintentar"), onClick: () => { void resumenHook.refrescar(); } }}
      />,
    );
  }

  const detalleActivo = (() => {
    if (activa?.tipo === "lista" && listaVisible) {
      if (empresaListaTicker) {
        return (
          <VistaEmpresaLista
            ticker={empresaListaTicker}
            nombreFallback={nombres[empresaListaTicker] ?? empresaListaTicker}
            listaNombre={listaVisible.nombre}
            movil={!escritorio}
            onVolver={volverDeEmpresaLista}
            onOpciones={() => setHojaEmpresa(empresaListaTicker)}
            precioVivo={listaVisible.precios.find(
              (p) => p.ticker.toUpperCase() === empresaListaTicker.toUpperCase(),
            )?.precio ?? null}
          />
        );
      }
      return (
        <DetalleLista
          lista={listaVisible}
          nombres={nombres}
          precios={Object.fromEntries(
            (listaVisible.precios ?? []).map((p) => [p.ticker.toUpperCase(), {
              precio: p.precio != null ? Number(p.precio) : null,
              hoy: p.hoy_pct != null ? Number(p.hoy_pct) : null,
            }]),
          )}
          movil={!escritorio}
          horaConsulta={horaConsulta}
          colapsandoTicker={pendiente?.tipo === "empresa" && pendiente.fase === "colapsando"
            && pendiente.listaId === listaVisible.id ? pendiente.ticker : null}
          onVolver={volverLista}
          onAnadir={() => setHojaAddEmpresa(true)}
          onElegirEmpresa={abrirEmpresaLista}
          onOpciones={() => setHojaLista(true)}
        />
      );
    }
    if (carteraActiva) {
      if (verCoincidencias && !posicionTicker) {
        return (
          <DetalleCoincidencias
            datos={coincDatos}
            cargando={coincHook.cargando}
            fallo={typeof coincHook.datos === "string"
              ? coincHook.datos
              : coincHook.fallo ? t("seguimiento_error_cargar") : null}
            movil={!escritorio}
            horaConsulta={horaConsulta}
            nombres={nombres}
            estrategiaEnlazada={estrategiaEnlazada}
            onVolver={volverDeCoincidencias}
            onComparar={() => setHojaComparar(true)}
            onReintentar={refrescarCartera}
            onAbrirPosicion={abrirPosicion}
          />
        );
      }
      if (posicionTicker && posicionVisible) {
        return (
          <VistaPosicionEmpresa
            ticker={posicionTicker}
            titulo={nombrePosicionSel}
            carteraNombre={carteraActiva.nombre}
            movil={!escritorio}
            pagina={paginaPos}
            onPagina={cambiarPaginaPos}
            onVolver={volverDePosicion}
            onAddCompra={() => setHojaAddCompra(true)}
            precioVivo={precioActual(posicionVisible)}
          >
            <DetallePosicion
              cartera={carteraActiva}
              posicion={posicionVisible}
              nombre={nombrePosicionSel}
              movil={!escritorio}
              sinCabecera
              colapsandoCompraId={pendiente?.tipo === "compra" && pendiente.fase === "colapsando"
                && pendiente.carteraId === carteraActiva.id ? pendiente.compraId : null}
              onVolver={volverDePosicion}
              onEditarMovimiento={(movimiento) => setHojaEditarCompra(movimiento)}
              onAddCompra={() => setHojaAddCompra(true)}
            />
          </VistaPosicionEmpresa>
        );
      }
      return (
        <DetalleCartera
          cartera={carteraActiva}
          detalle={detalleVisible}
          serie={serieVisible}
          serieActual={serieActual}
          serieCargando={serieCargando}
          serieError={serieError}
          periodo={periodo}
          modoPos={modoPos}
          nombres={nombres}
          estrategiaEnlazada={estrategiaEnlazada}
          movil={!escritorio}
          horaConsulta={horaConsulta}
          detalleError={detalleError}
          onReintentar={refrescarCartera}
          onReintentarSerie={() => { void serieHook.refrescar(); }}
          coinResumen={coinResumen}
          onVolver={volverLista}
          onPeriodo={setPeriodo}
          onModo={setModoPos}
          onComparar={() => setHojaComparar(true)}
          onAbrirPosicion={abrirPosicion}
          onAddPosicion={() => setHojaAddPosicion(true)}
          onOpciones={() => setHojaCartera(true)}
          onImportar={() => setHojaCrear("importar")}
          onVerCoincidencias={abrirCoincidencias}
        />
      );
    }
    return null;
  })();

  const vacio = carteras.length === 0 && listas.length === 0;
  const lista = (
    <ListaSeguimiento
      carteras={carteras}
      listas={listas}
      estrategias={estrategias}
      horaConsulta={resumen.hora_consulta}
      activa={escritorio ? activa : null}
      onAbrir={seleccionar}
      onCrear={abrirCrear}
      onImportar={() => setHojaCrear("importar")}
    />
  );

  if (escritorio) {
    return (
      <>
        <div className="mi-desk">
          <div className="mi-maestro">
            {selectorVista}
            {!vacio && lista}
          </div>
          <section
            className="mi-detalle"
            aria-label={vacio ? undefined : t("seguimiento_detalle_aria", {
              nombre: carteraActiva?.nombre ?? listaActiva?.nombre ?? "",
            })}
          >
            {vacio ? lista : <div className="fi mi sg-detalle-fi">{detalleActivo}</div>}
          </section>
        </div>
        {hojasPortal}
        {dialogoPortal}
        {avisoDeshacer}
      </>
    );
  }

  return (
    <>
      <div className={`fi lv-principal sg-movil${activa ? " sg-sub" : ""}`}>
        {activa ? detalleActivo : lista}
      </div>
      {hojasPortal}
      {dialogoPortal}
      {avisoDeshacer}
    </>
  );
}
