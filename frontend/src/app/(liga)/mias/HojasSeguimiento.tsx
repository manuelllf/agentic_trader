"use client";

import { useEffect, useId, useState, type ChangeEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { type Estrategia } from "@/lib/liga/api";
import { Escudo } from "../_ui/Escudo";
import { Hoja } from "../_ui/Hoja";
import { IconoSeguimiento, TileSeguimiento } from "./IconosSeguimiento";
import { recordarNombre } from "./nombres";
import { SegmentoLiga } from "../liga/SegmentoLiga";
import {
  anadirItem,
  buscarEmpresaSeguimiento,
  confirmarImportacion,
  crearCartera,
  crearCompra,
  crearLista,
  crearMovimiento,
  editarCartera,
  editarLista,
  editarMovimiento,
  previsualizarImportacion,
  type Compra,
  type EmpresaBusquedaSeguimiento as EmpresaBusqueda,
  type ImportarResultado,
  type Posicion,
  type PrevisualizacionImportacion,
  type TipoMovimiento,
} from "./seguimientoApi";
import {
  accionesTexto,
  dolares,
  dolaresConSigno,
  fechaCorta,
  fechaLarga,
  fechaEsValida,
  fechaNoFutura,
  hoyNY,
  normalizarNumero,
  numeroCabeEnCompra,
  textoNumero,
  ultimoDiaLaborableNY,
} from "./seguimientoModelo";

type Avisar = (texto: string, error?: boolean) => void;

function mensajeErrorImportacion(codigo: string, t: (clave: string) => string): string {
  switch (codigo) {
    case "fichero_grande":
    case "fichero_demasiado_grande":
      return t("seguimiento_importar_error_fichero_grande");
    case "fichero_vacio":
      return t("seguimiento_importar_error_vacio");
    case "demasiadas_filas":
      return t("seguimiento_importar_error_demasiadas_filas");
    case "cabecera":
    case "cabecera_invalida":
      return t("seguimiento_importar_error_cabecera");
    case "separador_ambiguo":
      return t("seguimiento_importar_error_separador_ambiguo");
    case "separador":
    case "separador_no_detectado":
      return t("seguimiento_importar_error_separador");
    case "formato":
    case "formato_no_soportado":
    case "codificacion_no_soportada":
      return t("seguimiento_importar_error_formato");
    default:
      return t("seguimiento_importar_error_formato");
  }
}

function mensajeMotivo(motivo: string, t: (clave: string) => string): string {
  switch (motivo) {
    case "ticker_desconocido":
      return t("seguimiento_motivo_ticker_desconocido");
    case "numero_invalido":
      return t("seguimiento_motivo_numero_invalido");
    case "numero_ambiguo":
      return t("seguimiento_motivo_numero_ambiguo");
    case "valor_no_positivo":
      return t("seguimiento_motivo_valor_no_positivo");
    case "fecha_invalida":
      return t("seguimiento_motivo_fecha_invalida");
    case "fecha_futura":
      return t("seguimiento_motivo_fecha_futura");
    case "venta_no_soportada":
      return t("seguimiento_motivo_venta_no_soportada");
    case "dividendo_no_soportado":
      return t("seguimiento_motivo_dividendo_no_soportado");
    case "venta_supera":
      return t("seguimiento_motivo_venta_supera");
    case "split_omitido":
      return t("seguimiento_motivo_split_omitido");
    case "tipo_no_soportado":
      return t("seguimiento_motivo_tipo_no_soportado");
    case "duplicada":
      return t("seguimiento_motivo_duplicada");
    case "limite":
      return t("seguimiento_motivo_limite");
    default:
      return t("seguimiento_motivo_desconocido");
  }
}

function ErrorLinea({ texto }: { texto: string | null }) {
  if (!texto) return null;
  return <p className="cu-error sg-error" role="alert">{texto}</p>;
}

/** Hoja «Periodo de la curva»: inicio, último mes o última semana, con la elegida marcada. */
export function HojaPeriodo({
  abierta, onCerrar, periodo, fechaInicio, onElegir,
}: {
  abierta: boolean;
  onCerrar: () => void;
  periodo: "total" | "mes" | "semana";
  fechaInicio: string | null;
  onElegir: (periodo: "total" | "mes" | "semana") => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const opciones: { valor: "total" | "mes" | "semana"; titulo: string; sub: string }[] = [
    {
      valor: "total",
      titulo: t("seguimiento_periodo_inicio"),
      sub: fechaInicio
        ? t("seguimiento_periodo_inicio_sub", { fecha: fechaLarga(fechaInicio, locale) })
        : t("seguimiento_periodo_inicio_sub_todo"),
    },
    { valor: "mes", titulo: t("seguimiento_periodo_mes"), sub: t("seguimiento_periodo_mes_sub") },
    { valor: "semana", titulo: t("seguimiento_periodo_semana"), sub: t("seguimiento_periodo_semana_sub") },
  ];
  return (
    <Hoja abierta={abierta} titulo={t("seguimiento_periodo_titulo")} accion={t("seguimiento_cerrar")} onCerrar={onCerrar}>
      <div className="cu sg-form">
        <ul className="cu-grupo">
          {opciones.map((op) => (
            <li key={op.valor}>
              <button
                type="button"
                className="cu-celda sg-op"
                aria-pressed={periodo === op.valor}
                onClick={() => { onElegir(op.valor); onCerrar(); }}
              >
                <span className="t">
                  <b>{op.titulo}</b>
                  <small>{op.sub}</small>
                </span>
                <span className="sg-ok" aria-hidden="true">
                  {periodo === op.valor && <IconoSeguimiento glifo="check" tamano={20} grosor={2.2} />}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="cu-pie">{t("seguimiento_periodo_pie")}</p>
      </div>
    </Hoja>
  );
}

/** Hoja «¿Qué quieres crear?» con cartera, lista o importar. */
export function HojaCrear({
  abierta, onCerrar, onElegir,
}: {
  abierta: boolean;
  onCerrar: () => void;
  onElegir: (tipo: "cartera" | "lista" | "importar") => void;
}) {
  const t = useTranslations();
  const elegir = (tipo: "cartera" | "lista" | "importar") => {
    onCerrar();
    onElegir(tipo);
  };
  return (
    <Hoja abierta={abierta} titulo={t("seguimiento_que_crear")} accion={t("seguimiento_cerrar")} onCerrar={onCerrar}>
      <div className="cu sg-form">
        <ul className="cu-grupo">
          <li>
            <button type="button" className="cu-celda sg-op" onClick={() => elegir("cartera")}>
              <TileSeguimiento tipo="wallet" tamano={34} />
              <span className="t">
                <b>{t("seguimiento_cartera")}</b>
                <small>{t("seguimiento_cartera_sub_menu")}</small>
              </span>
              <span />
            </button>
          </li>
          <li>
            <button type="button" className="cu-celda sg-op" onClick={() => elegir("lista")}>
              <TileSeguimiento tipo="lista" tamano={34} />
              <span className="t">
                <b>{t("seguimiento_lista")}</b>
                <small>{t("seguimiento_lista_sub_menu")}</small>
              </span>
              <span />
            </button>
          </li>
          <li>
            <button type="button" className="cu-celda sg-op" onClick={() => elegir("importar")}>
              <TileSeguimiento tipo="importar" tamano={34} />
              <span className="t">
                <b>{t("seguimiento_importar_titulo")}</b>
                <small>{t("seguimiento_importar_sub")}</small>
              </span>
              <span />
            </button>
          </li>
        </ul>
      </div>
    </Hoja>
  );
}

function FilaEstrategia({
  estrategia, seleccionada, onElegir,
}: { estrategia: Estrategia; seleccionada: boolean; onElegir: () => void }) {
  const t = useTranslations();
  return (
    <li>
      <button type="button" className="cu-celda sg-op" aria-pressed={seleccionada} onClick={onElegir}>
        <Escudo valor={estrategia.escudo} baldosa tamano={34} etiqueta={estrategia.nombre} />
        <span className="t">
          <b>{estrategia.nombre}</b>
          <small>{t("seguimiento_tuya")}</small>
        </span>
        <span className="sg-ok" aria-hidden="true">
          {seleccionada && <IconoSeguimiento glifo="check" tamano={20} grosor={2.2} />}
        </span>
      </button>
    </li>
  );
}

function FilaSoloSp({ seleccionada, onElegir }: { seleccionada: boolean; onElegir: () => void }) {
  const t = useTranslations();
  return (
    <li>
      <button type="button" className="cu-celda sg-op" aria-pressed={seleccionada} onClick={onElegir}>
        <span />
        <span className="t">
          <b>{t("seguimiento_solo_sp500")}</b>
          <small>{t("seguimiento_sin_estrategia")}</small>
        </span>
        <span className="sg-ok" aria-hidden="true">
          {seleccionada && <IconoSeguimiento glifo="check" tamano={20} grosor={2.2} />}
        </span>
      </button>
    </li>
  );
}

function SelectorEstrategia({
  estrategias, valor, onCambiar,
}: { estrategias: readonly Estrategia[]; valor: string | null; onCambiar: (id: string | null) => void }) {
  const elegibles = estrategias.filter((e) => e.estado !== "borrador");
  return (
    <ul className="cu-grupo sg-estrategias">
      {elegibles.map((e) => (
        <FilaEstrategia key={e.id} estrategia={e} seleccionada={valor === e.id} onElegir={() => onCambiar(e.id)} />
      ))}
      <FilaSoloSp seleccionada={valor === null} onElegir={() => onCambiar(null)} />
    </ul>
  );
}

/** Hoja para crear o editar una cartera (nombre y estrategia enlazada opcional). */
export function HojaCartera({
  abierta, onCerrar, estrategias, cartera, onGuardada, onEliminar, onAvisar,
}: {
  abierta: boolean;
  onCerrar: () => void;
  estrategias: readonly Estrategia[];
  cartera?: { id: string; nombre: string; estrategia_id: string | null } | null;
  onGuardada: (id: string, nombre: string) => void;
  onEliminar?: () => void | Promise<void>;
  onAvisar: Avisar;
}) {
  const t = useTranslations();
  const [nombre, setNombre] = useState(cartera?.nombre ?? "");
  const [estrategiaId, setEstrategiaId] = useState<string | null>(cartera?.estrategia_id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const esEdicion = Boolean(cartera);

  const valido = nombre.trim().length > 0 && nombre.trim().length <= 60;

  const guardar = async () => {
    if (!valido || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      const limpio = nombre.trim();
      if (cartera) {
        const r = await editarCartera(cartera.id, { nombre: limpio, estrategia_id: estrategiaId });
        if (typeof r === "string") {
          setError(r);
          return;
        }
        onAvisar(t("seguimiento_nombre_cambiado"));
        onGuardada(cartera.id, limpio);
      } else {
        const r = await crearCartera(limpio, estrategiaId);
        if (typeof r === "string") {
          setError(r);
          return;
        }
        onAvisar(t("seguimiento_crear_cartera_ok"));
        onGuardada(r.id, limpio);
      }
      onCerrar();
    } catch {
      setError(t("seguimiento_error_generico"));
    } finally {
      setEnviando(false);
    }
  };

  const eliminar = async () => {
    if (!cartera || !onEliminar || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await onEliminar();
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Hoja
      abierta={abierta}
      titulo={t(esEdicion ? "seguimiento_editar_cartera" : "seguimiento_nueva_cartera")}
      cancelar={t("seguimiento_cancelar")}
      accion={t(esEdicion ? "seguimiento_guardar" : "seguimiento_crear")}
      accionDesactivada={!valido || enviando}
      onAccion={() => void guardar()}
      onCerrar={onCerrar}
    >
      <div className="cu sg-form">
        <ul className="cu-grupo">
          <li>
            <label className="cu-celda dato">
              <span>{t("seguimiento_nombre")}</span>
              <input
                className="sg-in sg-in-izq"
                type="text"
                maxLength={60}
                autoComplete="off"
                placeholder={t("seguimiento_nombre_ph_cartera")}
                value={nombre}
                disabled={enviando}
                onChange={(e) => { setNombre(e.target.value); setError(null); }}
              />
            </label>
          </li>
        </ul>
        <p className="cu-cab sg-cab-form">{t("seguimiento_comparar_con")}</p>
        <SelectorEstrategia estrategias={estrategias} valor={estrategiaId} onCambiar={(id) => { setEstrategiaId(id); setError(null); }} />
        {esEdicion && onEliminar && (
          <ul className="cu-grupo sg-acciones-peligro">
            <li>
              <button type="button" className="cu-celda sg-op peligro" disabled={enviando} onClick={() => void eliminar()}>
                <span className="sg-op-ico"><IconoSeguimiento glifo="borrar" /></span>
                <span className="t">
                  <b>{t("seguimiento_eliminar_cartera")}</b>
                  <small>{t("seguimiento_eliminar_cartera_d")}</small>
                </span>
                <span />
              </button>
            </li>
          </ul>
        )}
        <ErrorLinea texto={error} />
      </div>
    </Hoja>
  );
}

/** Hoja para crear, renombrar o eliminar una lista de seguimiento. */
export function HojaLista({
  abierta, onCerrar, lista, onGuardada, onEliminar, onAvisar,
}: {
  abierta: boolean;
  onCerrar: () => void;
  lista?: { id: string; nombre: string } | null;
  onGuardada: (id: string, nombre: string) => void;
  onEliminar?: () => void | Promise<void>;
  onAvisar: Avisar;
}) {
  const t = useTranslations();
  const [nombre, setNombre] = useState(lista?.nombre ?? "");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const esEdicion = Boolean(lista);

  const valido = nombre.trim().length > 0 && nombre.trim().length <= 60;

  const guardar = async () => {
    if (!valido || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      const limpio = nombre.trim();
      if (lista) {
        const r = await editarLista(lista.id, limpio);
        if (typeof r === "string") {
          setError(r);
          return;
        }
        onAvisar(t("seguimiento_nombre_cambiado"));
        onGuardada(lista.id, limpio);
      } else {
        const r = await crearLista(limpio);
        if (typeof r === "string") {
          setError(r);
          return;
        }
        onAvisar(t("seguimiento_crear_lista_ok"));
        onGuardada(r.id, limpio);
      }
      onCerrar();
    } catch {
      setError(t("seguimiento_error_generico"));
    } finally {
      setEnviando(false);
    }
  };

  const eliminar = async () => {
    if (!lista || !onEliminar || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await onEliminar();
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Hoja
      abierta={abierta}
      titulo={t(esEdicion ? "seguimiento_editar_lista" : "seguimiento_nueva_lista")}
      cancelar={t("seguimiento_cancelar")}
      accion={t(esEdicion ? "seguimiento_guardar" : "seguimiento_crear")}
      accionDesactivada={!valido || enviando}
      onAccion={() => void guardar()}
      onCerrar={onCerrar}
    >
      <div className="cu sg-form">
        <ul className="cu-grupo">
          <li>
            <label className="cu-celda dato">
              <span>{t("seguimiento_nombre")}</span>
              <input
                className="sg-in sg-in-izq"
                type="text"
                maxLength={60}
                autoComplete="off"
                placeholder={t("seguimiento_nombre_ph_lista")}
                value={nombre}
                disabled={enviando}
                onChange={(e) => { setNombre(e.target.value); setError(null); }}
              />
            </label>
          </li>
        </ul>
        {esEdicion && onEliminar && (
          <ul className="cu-grupo sg-acciones-peligro">
            <li>
              <button type="button" className="cu-celda sg-op peligro" disabled={enviando} onClick={() => void eliminar()}>
                <span className="sg-op-ico"><IconoSeguimiento glifo="borrar" /></span>
                <span className="t">
                  <b>{t("seguimiento_eliminar_lista")}</b>
                  <small>{t("seguimiento_borrar_d")}</small>
                </span>
                <span />
              </button>
            </li>
          </ul>
        )}
        <ErrorLinea texto={error} />
      </div>
    </Hoja>
  );
}

/** Hoja «Comparar con»: cambia la estrategia enlazada o deja solo el S&P 500. */
export function HojaComparar({
  abierta, onCerrar, carteraId, estrategias, estrategiaActual, onGuardada, onAvisar,
}: {
  abierta: boolean;
  onCerrar: () => void;
  carteraId: string;
  estrategias: readonly Estrategia[];
  estrategiaActual: string | null;
  onGuardada: () => void;
  onAvisar: Avisar;
}) {
  const t = useTranslations();
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const elegir = async (id: string | null) => {
    if (enviando || id === estrategiaActual) {
      if (id === estrategiaActual) onCerrar();
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const r = await editarCartera(carteraId, { estrategia_id: id });
      if (typeof r === "string") {
        setError(r);
        return;
      }
      onAvisar(t("seguimiento_estrategia_actualizada"));
      onGuardada();
      onCerrar();
    } catch {
      setError(t("seguimiento_error_generico"));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Hoja abierta={abierta} titulo={t("seguimiento_comparar_con")} accion={t("seguimiento_cerrar")} onCerrar={onCerrar}>
      <div className="cu sg-form">
        <ul className="cu-grupo sg-estrategias">
          {estrategias.filter((e) => e.estado !== "borrador").map((e) => (
            <FilaEstrategia
              key={e.id}
              estrategia={e}
              seleccionada={estrategiaActual === e.id}
              onElegir={() => void elegir(e.id)}
            />
          ))}
          <FilaSoloSp seleccionada={estrategiaActual === null} onElegir={() => void elegir(null)} />
        </ul>
        <ErrorLinea texto={error} />
      </div>
    </Hoja>
  );
}

function useBusquedaEmpresa(consulta: string, activa: boolean) {
  const [estado, setEstado] = useState<{ q: string; r: EmpresaBusqueda[] | string } | null>(null);
  const q = consulta.trim();
  useEffect(() => {
    if (!activa || !q) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      void buscarEmpresaSeguimiento(q, ctrl.signal)
        .then((r) => {
          if (ctrl.signal.aborted) return;
          setEstado({ q, r: typeof r === "string" ? r : r.slice(0, 8) });
        })
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [activa, q]);
  const cargando = activa && q.length > 0 && estado?.q !== q;
  const lista = activa && q.length > 0 && estado?.q === q && Array.isArray(estado.r) ? estado.r : [];
  const error = activa && q.length > 0 && estado?.q === q && typeof estado.r === "string" ? estado.r : null;
  return { q, cargando, lista, error };
}

function ResultadosBusqueda({
  consulta, activa, onElegir, excluir = [],
}: {
  consulta: string;
  activa: boolean;
  onElegir: (emp: EmpresaBusqueda) => void;
  excluir?: readonly string[];
}) {
  const t = useTranslations();
  const { q, cargando, lista, error } = useBusquedaEmpresa(consulta, activa);
  if (!activa || !q) return null;
  if (cargando) {
    return (
      <div role="status" aria-live="polite">
        <span className="sr-only">{t("seguimiento_cargando")}</span>
        <div aria-hidden="true">
          <span className="esqueleto-bloque sg-esq-fila" />
          <span className="esqueleto-bloque sg-esq-fila" />
        </div>
      </div>
    );
  }
  if (error) return <p className="cu-error sg-error" role="alert">{error}</p>;
  const visibles = lista.filter((emp) => !excluir.includes(emp.ticker));
  if (visibles.length === 0) {
    return <p className="sg-busca-estado">{t("seguimiento_sin_resultados")}</p>;
  }
  return (
    <ul className="cu-grupo sg-resultados">
      {visibles.map((emp) => {
        const nombre = emp.corto?.trim() || emp.nombre?.trim() || emp.ticker;
        return (
          <li key={emp.ticker}>
            <button type="button" className="cu-celda sg-op" onClick={() => onElegir(emp)}>
              <span />
              <span className="t">
                <b>{nombre}</b>
                <small>{emp.ticker}</small>
              </span>
              <span />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function CamposCompra({
  acciones, precio, fecha, onAcciones, onPrecio, onFecha, disabled = false,
}: {
  acciones: string;
  precio: string;
  fecha: string;
  onAcciones: (v: string) => void;
  onPrecio: (v: string) => void;
  onFecha: (v: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations();
  const hoy = hoyNY();
  return (
    <>
    <ul className="cu-grupo">
      <li>
        <label className="cu-celda dato">
          <span>{t("seguimiento_campo_acciones")}</span>
          <input
            className="sg-in"
            type="text"
            inputMode="decimal"
            placeholder={t("seguimiento_ph_acciones")}
            autoComplete="off"
            value={acciones}
            disabled={disabled}
            onChange={(e) => onAcciones(e.target.value)}
          />
        </label>
      </li>
      <li>
        <label className="cu-celda dato">
          <span>{t("seguimiento_campo_precio")}</span>
          <input
            className="sg-in"
            type="text"
            inputMode="decimal"
            placeholder={t("seguimiento_ph_precio")}
            autoComplete="off"
            value={precio}
            disabled={disabled}
            onChange={(e) => onPrecio(e.target.value)}
          />
        </label>
      </li>
      <li>
        <label className="cu-celda dato">
          <span>{t("seguimiento_fecha")}</span>
          <input
            className="sg-in"
            type="date"
            max={hoy}
            value={fecha}
            disabled={disabled}
            onChange={(e) => onFecha(e.target.value)}
          />
        </label>
      </li>
    </ul>
    {fecha && fechaEsValida(fecha) && !fechaNoFutura(fecha) && (
      <p className="cu-pie sg-pie-importar">{t("seguimiento_fecha_no_bolsa")}</p>
    )}
    </>
  );
}

function compraValida(acciones: string, precio: string, fecha: string,
                      locale: "es" | "en"): boolean {
  return numeroCabeEnCompra(acciones, locale) && numeroCabeEnCompra(precio, locale)
    && fechaNoFutura(fecha);
}

/** Hoja «Añadir posición»: buscador de empresa del catálogo y primera compra. */
export function HojaAddPosicion({
  abierta, onCerrar, carteraId, carteras, tickerInicial, nombreInicial, onAnadida, onAvisar,
}: {
  abierta: boolean;
  onCerrar: () => void;
  carteraId?: string;
  carteras?: readonly { id: string; nombre: string }[];
  tickerInicial?: string | null;
  nombreInicial?: string | null;
  onAnadida: (carteraId: string) => void;
  onAvisar: Avisar;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [consulta, setConsulta] = useState(nombreInicial ?? tickerInicial ?? "");
  const [ticker, setTicker] = useState<string | null>(tickerInicial ?? null);
  const [carteraSel, setCarteraSel] = useState<string | null>(carteraId ?? carteras?.[0]?.id ?? null);
  const carteraEfectiva = carteras ? carteraSel : (carteraId ?? null);
  const [acciones, setAcciones] = useState("");
  const [precio, setPrecio] = useState("");
  const [fecha, setFecha] = useState(ultimoDiaLaborableNY());
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const valido = Boolean(ticker) && Boolean(carteraEfectiva) && compraValida(acciones, precio, fecha, locale);

  const elegir = (emp: EmpresaBusqueda) => {
    const nombre = emp.corto?.trim() || emp.nombre?.trim() || emp.ticker;
    recordarNombre(emp.ticker, nombre);
    setTicker(emp.ticker);
    setConsulta(nombre);
    setError(null);
  };

  const guardar = async () => {
    if (!ticker || !carteraEfectiva || !valido || enviando) return;
    const accionesNorm = normalizarNumero(acciones, locale);
    const precioNorm = normalizarNumero(precio, locale);
    if (accionesNorm === null || precioNorm === null) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await crearCompra(carteraEfectiva, { ticker, acciones: accionesNorm, precio: precioNorm, fecha });
      if (typeof r === "string") {
        setError(r);
        return;
      }
      onAvisar(t("seguimiento_posicion_anadida"));
      onAnadida(carteraEfectiva);
      onCerrar();
    } catch {
      setError(t("seguimiento_error_generico"));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Hoja
      abierta={abierta}
      titulo={t("seguimiento_anadir_posicion")}
      cancelar={t("seguimiento_cancelar")}
      accion={t("seguimiento_anadir")}
      accionDesactivada={!valido || enviando}
      onAccion={() => void guardar()}
      onCerrar={onCerrar}
    >
      <div className="cu sg-form">
        {carteras && (
          <>
            <p className="cu-cab sg-cab-form">{t("seguimiento_cartera")}</p>
            {carteras.length === 0 ? (
              <p className="cu-pie sg-pie-importar">{t("seguimiento_pasar_sin_carteras")}</p>
            ) : (
              <ul className="cu-grupo">
                {carteras.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="cu-celda sg-op"
                      aria-pressed={carteraSel === c.id}
                      disabled={enviando}
                      onClick={() => { setCarteraSel(c.id); setError(null); }}
                    >
                      <TileSeguimiento tipo="wallet" tamano={34} />
                      <span className="t"><b>{c.nombre}</b></span>
                      <span className="sg-ok" aria-hidden="true">
                        {carteraSel === c.id && <IconoSeguimiento glifo="check" tamano={20} grosor={2.2} />}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <ul className="cu-grupo">
          <li>
            <label className="cu-celda dato">
              <span>{t("seguimiento_empresa")}</span>
              <input
                className="sg-in sg-in-izq"
                type="search"
                autoComplete="off"
                placeholder={t("seguimiento_buscar_ph")}
                value={consulta}
                disabled={enviando}
                onChange={(e) => { setConsulta(e.target.value); setTicker(null); setError(null); }}
              />
            </label>
          </li>
        </ul>
        <ResultadosBusqueda consulta={consulta} activa={ticker === null} onElegir={elegir} />
        <CamposCompra
          acciones={acciones}
          precio={precio}
          fecha={fecha}
          onAcciones={(v) => { setAcciones(v); setError(null); }}
          onPrecio={(v) => { setPrecio(v); setError(null); }}
          onFecha={(v) => { setFecha(v); setError(null); }}
          disabled={enviando}
        />
        <ErrorLinea texto={error} />
      </div>
    </Hoja>
  );
}

/** Hoja «Registrar operación»: compra, venta o dividendo, con empresa fijada o buscador. */
export function HojaMovimiento({
  abierta, onCerrar, carteraId, ticker: tickerFijo, nombre: nombreFijo,
  accionesDisponibles: disponiblesProp, precioMedio: precioMedioProp, posiciones,
  onAnadida, onAvisar,
}: {
  abierta: boolean;
  onCerrar: () => void;
  carteraId: string;
  ticker?: string | null;
  nombre?: string;
  accionesDisponibles?: number | null;
  precioMedio?: number | null;
  posiciones?: Posicion[];
  onAnadida: () => void;
  onAvisar: Avisar;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [tipo, setTipo] = useState<TipoMovimiento>("compra");
  const [consulta, setConsulta] = useState(nombreFijo ?? tickerFijo ?? "");
  const [ticker, setTicker] = useState<string | null>(tickerFijo ?? null);
  const [acciones, setAcciones] = useState("");
  const [precio, setPrecio] = useState("");
  const [importe, setImporte] = useState("");
  const [fecha, setFecha] = useState(ultimoDiaLaborableNY());
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Sin ticker fijo, lo disponible y el medio salen de la posicion elegida en el buscador.
  const posicionElegida = ticker && posiciones
    ? posiciones.find((p) => p.ticker.toUpperCase() === ticker.toUpperCase()) ?? null
    : null;
  const accionesDisponibles = disponiblesProp != null
    ? disponiblesProp
    : posicionElegida && !posicionElegida.cerrada ? Number(posicionElegida.acciones) : null;
  const precioMedio = precioMedioProp != null
    ? precioMedioProp
    : posicionElegida ? Number(posicionElegida.precio_medio) : null;
  const accionesNum = Number(normalizarNumero(acciones, locale) ?? NaN);
  const superaVenta = tipo === "venta"
    && accionesDisponibles != null
    && Number.isFinite(accionesNum)
    && accionesNum > accionesDisponibles;
  const valido = Boolean(ticker) && !superaVenta && (tipo === "dividendo"
    ? numeroCabeEnCompra(importe, locale) && fechaNoFutura(fecha)
    : compraValida(acciones, precio, fecha, locale));

  const elegir = (emp: EmpresaBusqueda) => {
    const nombreEmp = emp.corto?.trim() || emp.nombre?.trim() || emp.ticker;
    recordarNombre(emp.ticker, nombreEmp);
    setTicker(emp.ticker);
    setConsulta(nombreEmp);
    setError(null);
  };

  const guardar = async () => {
    if (!ticker || !valido || enviando) return;
    const fechaNorm = fecha;
    setEnviando(true);
    setError(null);
    try {
      const base = { tipo, ticker, fecha: fechaNorm };
      const datos = tipo === "dividendo"
        ? { ...base, importe: normalizarNumero(importe, locale) ?? "" }
        : {
          ...base,
          acciones: normalizarNumero(acciones, locale) ?? "",
          precio: normalizarNumero(precio, locale) ?? "",
        };
      const r = await crearMovimiento(carteraId, datos);
      if (typeof r === "string") {
        setError(r);
        return;
      }
      onAvisar(t(tipo === "venta"
        ? "seguimiento_venta_registrada"
        : tipo === "dividendo"
          ? "seguimiento_dividendo_registrado"
          : "seguimiento_compra_registrada"));
      onAnadida();
      onCerrar();
    } catch {
      setError(t("seguimiento_error_generico"));
    } finally {
      setEnviando(false);
    }
  };

  const estimadoVenta = tipo === "venta" && precioMedio != null
    && Number.isFinite(accionesNum) && accionesNum > 0
    ? accionesNum * (Number(normalizarNumero(precio, locale) ?? NaN) - precioMedio)
    : null;
  const hoy = hoyNY();

  return (
    <Hoja
      abierta={abierta}
      titulo={t(tickerFijo ? "seguimiento_registrar_operacion" : "seguimiento_nueva_operacion")}
      cancelar={t("seguimiento_cancelar")}
      accion={t("seguimiento_anadir")}
      accionDesactivada={!valido || enviando}
      onAccion={() => void guardar()}
      onCerrar={onCerrar}
    >
      <div className="cu sg-form">
        {tickerFijo ? (
          <p className="cu-frase sg-frase">{nombreFijo || tickerFijo}</p>
        ) : (
          <>
            <ul className="cu-grupo">
              <li>
                <label className="cu-celda dato">
                  <span>{t("seguimiento_empresa")}</span>
                  <input
                    className="sg-in sg-in-izq"
                    type="search"
                    autoComplete="off"
                    placeholder={t("seguimiento_buscar_ph")}
                    value={consulta}
                    disabled={enviando}
                    onChange={(e) => { setConsulta(e.target.value); setTicker(null); setError(null); }}
                  />
                </label>
              </li>
            </ul>
            <ResultadosBusqueda consulta={consulta} activa={ticker === null} onElegir={elegir} />
          </>
        )}
        <SegmentoLiga
          className="sg-hoja-seg"
          etiquetaGrupo={t("seguimiento_tipo_grupo_aria")}
          valor={tipo}
          desactivado={enviando}
          opciones={[
            { valor: "compra" as const, etiqueta: t("seguimiento_tipo_compra") },
            { valor: "venta" as const, etiqueta: t("seguimiento_tipo_venta") },
            { valor: "dividendo" as const, etiqueta: t("seguimiento_tipo_dividendo") },
          ]}
          onChange={(v) => { setTipo(v); setError(null); }}
        />
        {tipo === "dividendo" ? (
          <>
            <ul className="cu-grupo">
              <li>
                <label className="cu-celda dato">
                  <span>{t("seguimiento_campo_importe")}</span>
                  <input
                    className="sg-in"
                    type="text"
                    inputMode="decimal"
                    placeholder={t("seguimiento_ph_precio")}
                    autoComplete="off"
                    value={importe}
                    disabled={enviando}
                    onChange={(e) => { setImporte(e.target.value); setError(null); }}
                  />
                </label>
              </li>
              <li>
                <label className="cu-celda dato">
                  <span>{t("seguimiento_fecha")}</span>
                  <input
                    className="sg-in"
                    type="date"
                    max={hoy}
                    value={fecha}
                    disabled={enviando}
                    onChange={(e) => { setFecha(e.target.value); setError(null); }}
                  />
                </label>
              </li>
            </ul>
            <p className="cu-pie">{t("seguimiento_dividendo_ayuda")}</p>
          </>
        ) : (
          <>
            <CamposCompra
              acciones={acciones}
              precio={precio}
              fecha={fecha}
              onAcciones={(v) => { setAcciones(v); setError(null); }}
              onPrecio={(v) => { setPrecio(v); setError(null); }}
              onFecha={(v) => { setFecha(v); setError(null); }}
              disabled={enviando}
            />
            {tipo === "venta" && estimadoVenta !== null && Number.isFinite(estimadoVenta) && (
              <ul className="cu-grupo">
                <li>
                  <div className="cu-celda dato">
                    <span>{t("seguimiento_resultado_realizado")}</span>
                    <span className="valor fuerte num">{dolaresConSigno(estimadoVenta, locale)}</span>
                  </div>
                </li>
              </ul>
            )}
            <p className="cu-pie">
              {tipo === "venta"
                ? (accionesDisponibles != null && accionesDisponibles > 0
                  ? t("seguimiento_venta_ayuda", { acciones: accionesTexto(accionesDisponibles, locale) })
                  : t("seguimiento_venta_sin_acciones"))
                : t("seguimiento_compra_ayuda")}
            </p>
          </>
        )}
        {superaVenta && accionesDisponibles != null && (
          <ErrorLinea texto={t("seguimiento_venta_supera", {
            acciones: accionesTexto(accionesDisponibles, locale),
          })} />
        )}
        <ErrorLinea texto={error} />
      </div>
    </Hoja>
  );
}

/** Hoja «Editar movimiento» con campos precargados, guardar y eliminar en rojo. */
export function HojaEditarCompra({
  abierta, onCerrar, carteraId, ticker, nombre, compra, onGuardada, onEliminar, onAvisar,
}: {
  abierta: boolean;
  onCerrar: () => void;
  carteraId: string;
  ticker: string;
  nombre: string;
  compra: Compra;
  onGuardada: () => void;
  onEliminar: () => void | Promise<void>;
  onAvisar: Avisar;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const tipoMov: TipoMovimiento = (compra.tipo as TipoMovimiento) ?? "compra";
  const esDividendo = tipoMov === "dividendo";
  const [acciones, setAcciones] = useState(textoNumero(compra.acciones ?? "", locale));
  const [precio, setPrecio] = useState(textoNumero(compra.precio ?? "", locale));
  const [importe, setImporte] = useState(textoNumero(compra.importe ?? "", locale));
  const [fecha, setFecha] = useState(compra.fecha);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const valido = esDividendo
    ? numeroCabeEnCompra(importe, locale) && fechaNoFutura(fecha)
    : compraValida(acciones, precio, fecha, locale);

  const guardar = async () => {
    if (!valido || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      const datos = esDividendo
        ? { importe: normalizarNumero(importe, locale) ?? "", fecha }
        : {
          acciones: normalizarNumero(acciones, locale) ?? "",
          precio: normalizarNumero(precio, locale) ?? "",
          fecha,
        };
      const r = await editarMovimiento(carteraId, compra.id, datos);
      if (typeof r === "string") {
        setError(r);
        return;
      }
      onAvisar(t("seguimiento_movimiento_actualizado"));
      onGuardada();
      onCerrar();
    } catch {
      setError(t("seguimiento_error_generico"));
    } finally {
      setEnviando(false);
    }
  };

  const eliminar = async () => {
    if (enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await onEliminar();
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Hoja
      abierta={abierta}
      titulo={t(esDividendo
        ? "seguimiento_editar_dividendo"
        : tipoMov === "venta"
          ? "seguimiento_editar_venta"
          : "seguimiento_editar_compra")}
      cancelar={t("seguimiento_cancelar")}
      accion={t("seguimiento_guardar")}
      accionDesactivada={!valido || enviando}
      onAccion={() => void guardar()}
      onCerrar={onCerrar}
    >
      <div className="cu sg-form">
        <p className="cu-frase sg-frase">{nombre || ticker}</p>
        {esDividendo ? (
          <ul className="cu-grupo">
            <li>
              <label className="cu-celda dato">
                <span>{t("seguimiento_campo_importe")}</span>
                <input
                  className="sg-in"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={importe}
                  disabled={enviando}
                  onChange={(e) => { setImporte(e.target.value); setError(null); }}
                />
              </label>
            </li>
            <li>
              <label className="cu-celda dato">
                <span>{t("seguimiento_fecha")}</span>
                <input
                  className="sg-in"
                  type="date"
                  max={hoyNY()}
                  value={fecha}
                  disabled={enviando}
                  onChange={(e) => { setFecha(e.target.value); setError(null); }}
                />
              </label>
            </li>
          </ul>
        ) : (
          <CamposCompra
            acciones={acciones}
            precio={precio}
            fecha={fecha}
            onAcciones={(v) => { setAcciones(v); setError(null); }}
            onPrecio={(v) => { setPrecio(v); setError(null); }}
            onFecha={(v) => { setFecha(v); setError(null); }}
            disabled={enviando}
          />
        )}
        <ul className="cu-grupo sg-acciones-peligro">
          <li>
            <button type="button" className="cu-celda sg-op peligro" disabled={enviando} onClick={() => void eliminar()}>
              <span className="sg-op-ico"><IconoSeguimiento glifo="borrar" /></span>
              <span className="t">
                <b>{t("seguimiento_eliminar_movimiento")}</b>
                <small>{t("seguimiento_eliminar_movimiento_sub")}</small>
              </span>
              <span />
            </button>
          </li>
        </ul>
        <ErrorLinea texto={error} />
      </div>
    </Hoja>
  );
}

/** Hoja «Añadir empresa» para una lista: buscar en el catálogo y añadir. */
export function HojaAnadirEmpresa({
  abierta, onCerrar, listaId, existentes, onAnadida, onAvisar,
}: {
  abierta: boolean;
  onCerrar: () => void;
  listaId: string;
  existentes: readonly string[];
  onAnadida: () => void;
  onAvisar: Avisar;
}) {
  const t = useTranslations();
  const [consulta, setConsulta] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const elegir = async (emp: EmpresaBusqueda) => {
    if (enviando) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await anadirItem(listaId, emp.ticker);
      if (typeof r === "string") {
        setError(r);
        return;
      }
      onAvisar(t("seguimiento_empresa_anadida"));
      onAnadida();
      onCerrar();
    } catch {
      setError(t("seguimiento_error_generico"));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Hoja
      abierta={abierta}
      titulo={t("seguimiento_anadir_empresa")}
      accion={t("seguimiento_cerrar")}
      onCerrar={onCerrar}
    >
      <div className="cu sg-form">
        <ul className="cu-grupo">
          <li>
            <label className="cu-celda dato">
              <span>{t("seguimiento_empresa")}</span>
              <input
                className="sg-in sg-in-izq"
                type="search"
                autoComplete="off"
                placeholder={t("seguimiento_buscar_empresa_ph")}
                value={consulta}
                disabled={enviando}
                onChange={(e) => { setConsulta(e.target.value); setError(null); }}
              />
            </label>
          </li>
        </ul>
        <ResultadosBusqueda consulta={consulta} activa onElegir={(emp) => void elegir(emp)} excluir={existentes} />
        <ErrorLinea texto={error} />
      </div>
    </Hoja>
  );
}

/** Hoja «Importar operaciones»: fichero, vista previa, destino y confirmación. */
export function HojaImportar({
  abierta, onCerrar, carteras, onImportada, onAvisar,
}: {
  abierta: boolean;
  onCerrar: () => void;
  carteras?: readonly { id: string; nombre: string }[];
  onImportada: (carteraId: string) => void;
  onAvisar: Avisar;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const fileId = useId();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [prev, setPrev] = useState<PrevisualizacionImportacion | null>(null);
  const [nombre, setNombre] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<ImportarResultado | null>(null);
  const [destino, setDestino] = useState<string>("nueva");

  const nombreEfectivo = (nombre ?? t("seguimiento_cartera_importada")).trim();
  const destinoCarteraId = destino === "nueva" ? null : destino;
  const nombreListo = destinoCarteraId !== null || nombreEfectivo.length > 0;
  const puedeImportar = Boolean(prev && !prev.error && prev.filas_ok.length > 0 && nombreListo && !cargando && !enviando);

  // Al cambiar el destino se rehace la vista previa: las ventas se contrastan con su cartera.
  const elegirDestino = (nuevo: string) => {
    setDestino(nuevo);
    setError(null);
    if (!archivo) return;
    setCargando(true);
    void previsualizarImportacion(archivo, nuevo === "nueva" ? null : nuevo)
      .then((r) => {
        if (typeof r === "string") {
          setError(r);
          return;
        }
        setPrev(r);
        if (r.error) setError(mensajeErrorImportacion(r.error, t));
      })
      .catch(() => setError(t("seguimiento_error_generico")))
      .finally(() => setCargando(false));
  };

  const alElegirFichero = async (evento: ChangeEvent<HTMLInputElement>) => {
    const fichero = evento.target.files?.[0] ?? null;
    if (!fichero) return;
    setArchivo(fichero);
    setPrev(null);
    setResultado(null);
    setError(null);
    setCargando(true);
    try {
      const r = await previsualizarImportacion(fichero, destinoCarteraId);
      if (typeof r === "string") {
        setError(r);
        return;
      }
      setPrev(r);
      if (r.error) setError(mensajeErrorImportacion(r.error, t));
    } catch {
      setError(t("seguimiento_error_generico"));
    } finally {
      setCargando(false);
    }
  };

  const confirmar = async () => {
    if (!prev || !puedeImportar || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await confirmarImportacion(nombreEfectivo, prev.filas_ok, destinoCarteraId);
      if (typeof r === "string") {
        setError(r);
        return;
      }
      setResultado(r);
      onAvisar(t("seguimiento_importar_resultado", { importadas: r.importadas }));
      if (r.cartera_id) onImportada(r.cartera_id);
    } catch {
      setError(t("seguimiento_error_generico"));
    } finally {
      setEnviando(false);
    }
  };

  const verCartera = () => {
    if (!resultado?.cartera_id) return;
    onCerrar();
  };

  return (
    <Hoja
      abierta={abierta}
      titulo={t("seguimiento_importar_titulo")}
      cancelar={t("seguimiento_cancelar")}
      accion={resultado ? t("seguimiento_cerrar") : t("seguimiento_importar_accion")}
      accionDesactivada={!resultado && (!puedeImportar || enviando)}
      onAccion={resultado ? onCerrar : () => void confirmar()}
      onCerrar={onCerrar}
    >
      <div className="cu sg-form">
        {resultado ? (
          <div className="sg-resultado-importacion">
            <p className="cu-frase sg-frase">{t("seguimiento_importar_resultado", { importadas: resultado.importadas })}</p>
            {resultado.rechazadas.length > 0 && (
              <>
                <p className="cu-error sg-error">{t("seguimiento_importar_rechazadas", { count: resultado.rechazadas.length })}</p>
                <ul className="cu-grupo">
                  {resultado.rechazadas.map((r) => (
                    <li key={`${r.fila}-${r.motivo}`}>
                      <div className="cu-celda alta">
                        <span className="t">
                          <b>{mensajeMotivo(r.motivo, t)}</b>
                          <small>
                            {t("seguimiento_importar_fila", { fila: r.fila })}
                            {r.contenido ? ` · ${r.contenido}` : ""}
                          </small>
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {(resultado.omitidas?.length ?? 0) > 0 && (
              <>
                <p className="sg-prev-cuenta">{t("seguimiento_importar_omitidas", { count: resultado.omitidas!.length })}</p>
                <ul className="cu-grupo">
                  {resultado.omitidas!.map((f) => (
                    <li key={`omit-${f.fila}-${f.motivo}`}>
                      <div className="cu-celda alta">
                        <span className="t">
                          <b>{mensajeMotivo(f.motivo, t)}</b>
                          <small>
                            {t("seguimiento_importar_fila", { fila: f.fila })}
                            {f.contenido ? ` · ${f.contenido}` : ""}
                          </small>
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {resultado.cartera_id && (
              <button type="button" className="mi-boton-pri" onClick={verCartera}>
                {t("seguimiento_importar_ver_cartera")}
              </button>
            )}
          </div>
        ) : (
          <>
            <p className="cu-frase sg-frase">{t("seguimiento_importar_frase_v3")}</p>
            <input
              id={fileId}
              type="file"
              accept=".csv,.xlsx"
              className="sr-only"
              aria-label={t("seguimiento_importar_fichero")}
              disabled={cargando || enviando}
              onChange={(e) => void alElegirFichero(e)}
            />
            <label htmlFor={fileId} className="cu-celda sg-op sg-file">
              <span className="sg-op-ico"><TileSeguimiento tipo="importar" tamano={34} /></span>
              <span className="t">
                <b>{archivo ? archivo.name : t("seguimiento_importar_elegir")}</b>
                <small>{t("seguimiento_importar_fichero")}</small>
              </span>
              <span />
            </label>
            {cargando && (
              <div role="status" aria-live="polite">
                <span className="sr-only">{t("seguimiento_cargando")}</span>
                <div aria-hidden="true"><span className="esqueleto-bloque sg-esq-fila" /></div>
              </div>
            )}
            <ErrorLinea texto={error} />
            {prev && !prev.error && (
              <div className="sg-preview">
                <p className="cu-cab sg-cab-form">{t("seguimiento_importar_leido")}</p>
                <p className="sg-prev-cuenta">
                  {t("seguimiento_importar_ok", { count: prev.filas_ok.length })}
                  {" "}
                  {t("seguimiento_importar_ok_detalle", {
                    compras: prev.filas_ok.filter((f) => (f.tipo ?? "compra") === "compra").length,
                    ventas: prev.filas_ok.filter((f) => f.tipo === "venta").length,
                    dividendos: prev.filas_ok.filter((f) => f.tipo === "dividendo").length,
                  })}
                </p>
                {prev.filas_ok.length > 0 && (
                  <ul className="cu-grupo">
                    {prev.filas_ok.map((f) => {
                      const tipoF = f.tipo ?? "compra";
                      return (
                        <li key={`ok-${f.fila}-${f.ticker}`}>
                          <div className="cu-celda alta sg-dos">
                            <span className="t">
                              <b>{tipoF === "dividendo"
                                ? t("seguimiento_importar_fila_ok_titulo_dividendo", { ticker: f.ticker })
                                : tipoF === "venta"
                                  ? t("seguimiento_importar_fila_ok_titulo_venta", {
                                    ticker: f.ticker, texto: accionesTexto(f.acciones, locale),
                                  })
                                  : t("seguimiento_importar_fila_ok_titulo", { ticker: f.ticker, acciones: Number(f.acciones), texto: accionesTexto(f.acciones, locale) })}</b>
                              <small>
                                {tipoF === "dividendo"
                                  ? t("seguimiento_importar_fila_ok_sub_div", {
                                    fecha: fechaCorta(f.fecha, locale),
                                  })
                                  : t("seguimiento_importar_fila_ok_sub", {
                                    fecha: fechaCorta(f.fecha, locale),
                                    precio: dolares(Number(f.precio), locale),
                                  })}
                              </small>
                            </span>
                            <span className="valor fuerte">{tipoF === "dividendo"
                              ? dolaresConSigno(Number(f.importe ?? 0), locale)
                              : dolares(Number(f.acciones) * Number(f.precio), locale)}</span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {(prev.omitidas?.length ?? 0) > 0 && (
                  <>
                    <p className="sg-prev-cuenta">{t("seguimiento_importar_omitidas", { count: prev.omitidas!.length })}</p>
                    <ul className="cu-grupo">
                      {prev.omitidas!.map((f) => (
                        <li key={`omit-${f.fila}-${f.motivo}`}>
                          <div className="cu-celda alta">
                            <span className="t">
                              <b>{mensajeMotivo(f.motivo, t)}</b>
                              <small>
                                {t("seguimiento_importar_fila", { fila: f.fila })}
                                {f.contenido ? ` · ${f.contenido}` : ""}
                              </small>
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {prev.filas_error.length > 0 && (
                  <>
                    <p className="sg-prev-cuenta sg-mal">{t("seguimiento_importar_errores", { count: prev.filas_error.length })}</p>
                    <ul className="cu-grupo">
                      {prev.filas_error.map((f) => (
                        <li key={`err-${f.fila}-${f.motivo}`}>
                          <div className="cu-celda alta">
                            <span className="t">
                              <b>{mensajeMotivo(f.motivo, t)}</b>
                              <small>
                                {t("seguimiento_importar_fila", { fila: f.fila })}
                                {f.contenido ? ` · ${f.contenido}` : ""}
                              </small>
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {prev.duplicadas.length > 0 && (
                  <p className="sg-prev-cuenta">
                    {t("seguimiento_importar_duplicadas", { count: prev.duplicadas.length })}
                    {" "}
                    {t("seguimiento_importar_duplicadas_filas", { filas: prev.duplicadas.join(", ") })}
                  </p>
                )}
                {(prev.ya_importadas?.length ?? 0) > 0 && (
                  <p className="sg-prev-cuenta">
                    {t("seguimiento_importar_ya_importadas", {
                      count: prev.ya_importadas!.length,
                      filas: prev.ya_importadas!.join(", "),
                    })}
                  </p>
                )}
                {prev.filas_ok.length === 0 && (
                  <p className="sg-prev-cuenta">{t("seguimiento_importar_ninguna")}</p>
                )}
                {(prev.filas_ok.length > 0 || prev.filas_error.length > 0) && carteras && carteras.length > 0 && (
                  <>
                    <p className="cu-cab sg-cab-form">{t("seguimiento_importar_destino")}</p>
                    <ul className="cu-grupo">
                      <li>
                        <button
                          type="button"
                          className="cu-celda sg-op"
                          aria-pressed={destino === "nueva"}
                          disabled={enviando}
                          onClick={() => elegirDestino("nueva")}
                        >
                          <TileSeguimiento tipo="importar" tamano={34} />
                          <span className="t"><b>{t("seguimiento_importar_nueva")}</b></span>
                          <span className="sg-ok" aria-hidden="true">
                            {destino === "nueva" && <IconoSeguimiento glifo="check" tamano={20} grosor={2.2} />}
                          </span>
                        </button>
                      </li>
                      {carteras.map((c) => (
                        <li key={c.id}>
                          <button
                            type="button"
                            className="cu-celda sg-op"
                            aria-pressed={destino === c.id}
                            disabled={enviando}
                            onClick={() => elegirDestino(c.id)}
                          >
                            <TileSeguimiento tipo="wallet" tamano={34} />
                            <span className="t"><b>{c.nombre}</b></span>
                            <span className="sg-ok" aria-hidden="true">
                              {destino === c.id && <IconoSeguimiento glifo="check" tamano={20} grosor={2.2} />}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {prev.filas_ok.length > 0 && destinoCarteraId === null && (
                  <ul className="cu-grupo sg-nombre-importar">
                    <li>
                      <label className="cu-celda dato">
                        <span>{t("seguimiento_importar_nombre_cartera")}</span>
                        <input
                          className="sg-in sg-in-izq"
                          type="text"
                          maxLength={60}
                          autoComplete="off"
                          value={nombre ?? t("seguimiento_cartera_importada")}
                          disabled={enviando}
                          onChange={(e) => { setNombre(e.target.value); setError(null); }}
                        />
                      </label>
                    </li>
                  </ul>
                )}
              </div>
            )}
            <p className="cu-pie sg-pie-importar">{t("seguimiento_importar_ayuda_v3")}</p>
            <p className="cu-pie sg-pie-importar">{t("seguimiento_importar_ayuda_limites")}</p>
          </>
        )}
      </div>
    </Hoja>
  );
}
