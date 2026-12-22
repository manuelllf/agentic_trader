import type { components } from "@vennett/liga-contrato/liga";
import type { Locale } from "@vennett/liga-dominio";

export type SeguimientoResumenApi = components["schemas"]["app__liga__rutas_seguimiento__SeguimientoOut"];
export type CarteraResumenApi = components["schemas"]["CarteraResumenOut"];
export type ListaResumenApi = components["schemas"]["ListaResumenOut"];
export type CarteraDetalleApi = components["schemas"]["CarteraDetalleOut"];
export type PosicionApi = components["schemas"]["PosicionSeguimientoOut"];
export type CompraApi = components["schemas"]["CompraOut"];
export type SerieApi = components["schemas"]["SerieOut"];
export type ImportarResultadoApi = components["schemas"]["ImportarOut"];
export type PrecioTickerApi = components["schemas"]["PrecioTickerOut"];
export type EmpresaBusquedaSeguimientoApi = components["schemas"]["EmpresaBusquedaSeguimientoOut"];
export type CoincidenciasApi = components["schemas"]["CoincidenciasOut"];
export type CoincidenciaFilaApi = components["schemas"]["CoincidenciaFilaOut"];

export type VistaMias = "estrategias" | "seguimiento";
export type ModoPosicion = "diario" | "total";
export type PeriodoSerie = "total" | "semana" | "mes";
export type TipoMovimiento = "compra" | "venta" | "dividendo";

export type FilaImportacionOk = {
  fila: number;
  ticker: string;
  tipo?: TipoMovimiento;
  acciones: string;
  precio: string;
  importe?: string;
  fecha: string;
};

export type FilaImportacionError = { fila: number; motivo: string; contenido?: string | null };

/** Fichero elegido en el móvil para la vista previa: la subida usa su uri local. */
export type FicheroImportacion = { name: string; contenido: Blob };

export type PrevisualizacionImportacion = {
  separador: string | null;
  codificacion: string | null;
  filas_ok: FilaImportacionOk[];
  filas_error: FilaImportacionError[];
  omitidas?: FilaImportacionError[];
  duplicadas: number[];
  ya_importadas?: number[];
  error: string | null;
};

/** Fila de la lista única de Seguimiento: primero las carteras y después las listas. */
export type FilaSeguimiento =
  | { tipo: "cartera"; id: string; nombre: string; empresas: number; valor: string; dif: string | null | undefined }
  | { tipo: "lista"; id: string; nombre: string; empresas: number };

/** Compra mínima para agrupar: el servidor agrupa por empresa en el detalle y no manda ticker en cada compra. */
/** Posición tal como puede llegar de un servidor anterior a los movimientos. */
export type PosicionCompat = Omit<PosicionApi, "movimientos"> & {
  movimientos?: readonly CompraApi[] | null;
};

/** Movimientos de la posición: un servidor anterior no los traía y solo quedan las compras. */
export function movimientosDe(posicion: PosicionCompat): CompraApi[] {
  return posicion.movimientos && posicion.movimientos.length > 0
    ? [...posicion.movimientos]
    : [...posicion.compras];
}

export type CompraParaAgrupar = {
  ticker: string;
  acciones: string | number | null;
  precio: string | number | null;
};

export type PosicionAgrupada<T extends CompraParaAgrupar = CompraParaAgrupar> = {
  ticker: string;
  acciones: number;
  precioMedio: number;
  coste: number;
  compras: T[];
};

/** Une resumen y detalle en el orden de la lista única, sin reordenar dentro de cada clase. */
export function filasSeguimiento(
  resumen: Pick<SeguimientoResumenApi, "carteras" | "listas"> | null | undefined,
): FilaSeguimiento[] {
  if (!resumen) return [];
  return [
    ...resumen.carteras.map((c) => ({
      tipo: "cartera" as const,
      id: c.id,
      nombre: c.nombre,
      empresas: c.empresas,
      valor: c.valor,
      dif: c.dif,
    })),
    ...resumen.listas.map((l) => ({
      tipo: "lista" as const,
      id: l.id,
      nombre: l.nombre,
      empresas: l.empresas,
    })),
  ];
}

/** Agrupa compras por empresa y pondera el precio medio por acciones, como el servidor. */
export function agruparCompras<T extends CompraParaAgrupar>(compras: readonly T[]): PosicionAgrupada<T>[] {
  const porTicker = new Map<string, { acciones: number; coste: number; compras: T[] }>();
  for (const compra of compras) {
    const ticker = compra.ticker.toUpperCase();
    // Un dividendo no tiene acciones ni precio: no entra en el coste de la posición.
    if (compra.acciones == null || compra.precio == null) continue;
    const acciones = Number(compra.acciones);
    const precio = Number(compra.precio);
    if (!Number.isFinite(acciones) || !Number.isFinite(precio)) continue;
    const actual = porTicker.get(ticker) ?? { acciones: 0, coste: 0, compras: [] };
    actual.acciones += acciones;
    actual.coste += acciones * precio;
    actual.compras.push(compra);
    porTicker.set(ticker, actual);
  }
  return [...porTicker.entries()].map(([ticker, dato]) => ({
    ticker,
    acciones: dato.acciones,
    precioMedio: dato.acciones > 0 ? dato.coste / dato.acciones : 0,
    coste: dato.coste,
    compras: dato.compras,
  }));
}

/** Porcentaje de la posición según el modo: hoy en Diario y desde las compras en Total. */
export function pctPosicion(posicion: PosicionApi, modo: ModoPosicion): number | null {
  return parsearPct(modo === "diario" ? posicion.hoy_pct : posicion.total_pct);
}

/** Tono de píldora por signo; nulo cuando el servidor no manda el porcentaje. */
export function tonoPct(valor: number | null): "bien" | "mal" | "neutro" {
  if (valor === null) return "neutro";
  return valor >= 0 ? "bien" : "mal";
}

export function parsearPct(valor: string | null | undefined): number | null {
  // "" es el hueco de la estrategia antes de empezar: no vale cero.
  if (valor == null || valor.trim() === "") return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

const NB = " ";

function etiquetaLocale(locale: Locale): "es-ES" | "en-US" {
  return locale === "en" ? "en-US" : "es-ES";
}

function redondear(valor: number, decimales: number): number {
  if (!Number.isFinite(valor)) return valor;
  const factor = 10 ** decimales;
  const escalado = Number((Math.abs(valor) * factor).toPrecision(12));
  const entero = Math.round(escalado);
  return valor < 0 && entero !== 0 ? -entero / factor : entero / factor;
}

export function numero(valor: number, decimales: number, locale: Locale): string {
  return new Intl.NumberFormat(etiquetaLocale(locale), {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
    useGrouping: true,
  }).format(valor);
}

/** Importe en dólares: en español «1.234,56 $» y en inglés «$1,234.56». */
export function dolares(valor: number, locale: Locale, decimales = 2): string {
  if (!Number.isFinite(valor)) return "-";
  const r = redondear(Math.abs(valor), decimales);
  const texto = numero(r, decimales, locale);
  return locale === "en" ? `$${texto}` : `${texto}${NB}$`;
}

export function dolaresConSigno(valor: number, locale: Locale, decimales = 2): string {
  if (!Number.isFinite(valor)) return "-";
  const r = redondear(valor, decimales);
  const signo = r > 0 ? "+" : r < 0 ? "-" : "";
  const texto = numero(Math.abs(r), decimales, locale);
  return locale === "en" ? `${signo}$${texto}` : `${signo}${texto}${NB}$`;
}

/** Porcentaje de Seguimiento: en español con espacio duro y en inglés sin espacio. */
export function porcentajeSeguimiento(valor: number, decimales: number, locale: Locale): string {
  const r = redondear(valor, decimales);
  const signo = r > 0 ? "+" : r < 0 ? "−" : "";
  const texto = numero(Math.abs(r), decimales, locale);
  return locale === "en" ? `${signo}${texto}%` : `${signo}${texto}${NB}%`;
}

/** Porcentaje sin signo más, para el peso: un peso no es una ganancia. */
export function porcentajeSinSigno(valor: number, decimales: number, locale: Locale): string {
  const r = redondear(valor, decimales);
  const signo = r < 0 ? "−" : "";
  const texto = numero(Math.abs(r), decimales, locale);
  return locale === "en" ? `${signo}${texto}%` : `${signo}${texto}${NB}%`;
}

export function accionesTexto(valor: string | number, locale: Locale): string {
  const n = Number(valor);
  if (!Number.isFinite(n)) return String(valor);
  return new Intl.NumberFormat(etiquetaLocale(locale), { maximumFractionDigits: 6 }).format(n);
}

/** Precio actual: el que trae la posición o el derivado de valor y acciones. */
export function precioActual(posicion: Pick<PosicionApi, "precio" | "valor" | "acciones">): number | null {
  const directo = Number(posicion.precio);
  if (Number.isFinite(directo) && directo > 0) return directo;
  if (posicion.valor == null) return null;
  const acciones = Number(posicion.acciones);
  const valor = Number(posicion.valor);
  if (!Number.isFinite(acciones) || acciones <= 0 || !Number.isFinite(valor)) return null;
  return valor / acciones;
}

export function costePosicion(posicion: PosicionApi): number {
  // El coste vivo lo manda el servidor: sumar las compras crudas ignora ventas y splits.
  const restanteTxt = posicion.coste_restante;
  if (restanteTxt != null && restanteTxt.trim() !== "") {
    const restante = Number(restanteTxt);
    if (Number.isFinite(restante)) return restante;
  }
  const coste = Number(posicion.acciones) * Number(posicion.precio_medio);
  return Number.isFinite(coste) ? coste : 0;
}

export function resultadoPosicion(posicion: PosicionApi): number | null {
  if (posicion.valor == null) return null;
  const valor = Number(posicion.valor);
  if (!Number.isFinite(valor)) return null;
  return valor - costePosicion(posicion);
}

/** Posición recalculada sin las compras ocultas al deshacer: valor y coste van a la par. */
export function posicionSinCompras(posicion: PosicionApi, idsOcultos: ReadonlySet<string>): PosicionApi {
  const visibles = posicion.compras.filter((c) => !idsOcultos.has(c.id));
  // Cada lote lleva sus acciones ajustadas por splits: sin eso, un factor global
  // mezcla lotes de antes y después del split y el resto sale inventado.
  const ajustadas = (c: CompraApi): number | null => {
    if (c.acciones_ajustadas == null) return null;
    const n = Number(c.acciones_ajustadas);
    return Number.isFinite(n) ? n : null;
  };
  let acciones: number;
  if (posicion.compras.length > 0 && posicion.compras.every((c) => ajustadas(c) !== null)) {
    acciones = visibles.reduce((acc, c) => acc + (ajustadas(c) ?? 0), 0);
  } else {
    const rawTotal = posicion.compras.reduce((acc, c) => acc + (Number(c.acciones) || 0), 0);
    const factor = rawTotal > 0 && Number.isFinite(Number(posicion.acciones))
      ? Number(posicion.acciones) / rawTotal
      : 1;
    const accionesRaw = visibles.reduce((acc, c) => acc + (Number(c.acciones) || 0), 0);
    acciones = accionesRaw * factor;
  }
  const coste = visibles.reduce((acc, c) => acc + (Number(c.acciones) || 0) * (Number(c.precio) || 0), 0);
  const precio = precioActual(posicion);
  const valor = precio !== null ? precio * acciones : null;
  const medio = acciones > 0 ? coste / acciones : 0;
  const totalPct = valor !== null && precio !== null && medio > 0
    ? String((precio / medio - 1) * 100)
    : null;
  return {
    ...posicion,
    compras: visibles,
    acciones: String(acciones),
    precio_medio: String(medio),
    valor: valor !== null ? String(valor) : null,
    total_pct: totalPct,
    // El peso depende del total de la cartera: con una compra oculta queda viejo.
    peso: null,
  };
}

/** Posición sin los movimientos ocultos al deshacer: replay con coste medio ponderado. */
export function posicionSinMovimientos(posicion: PosicionCompat, idsOcultos: ReadonlySet<string>): PosicionApi {
  const originales = movimientosDe(posicion);
  const visibles = originales.filter((m) => !idsOcultos.has(m.id));
  const netoCrudo = originales.reduce((acc, m) => {
    const tipo = m.tipo ?? "compra";
    if (tipo === "dividendo") return acc;
    const n = Number(m.acciones) || 0;
    return acc + (tipo === "venta" ? -n : n);
  }, 0);
  const factorGlobal = netoCrudo > 0 && Number.isFinite(Number(posicion.acciones))
    ? Number(posicion.acciones) / netoCrudo
    : 1;
  // Factor por lote desde su acción ajustada: un solo factor global mezcla lotes
  // de antes y después del split y la venta sale con otro número.
  const factorCompra = (m: CompraApi): number => {
    if ((m.tipo ?? "compra") !== "compra") return factorGlobal;
    const crudas = Number(m.acciones) || 0;
    const ajustadaRaw = m.acciones_ajustadas;
    if (crudas > 0 && ajustadaRaw != null && Number.isFinite(Number(ajustadaRaw))) {
      return Number(ajustadaRaw) / crudas;
    }
    return factorGlobal;
  };
  const indicePorId = new Map(originales.map((m, i) => [m.id, i] as const));
  const factorParaVenta = (idx: number): number => {
    let factor: number | null = null;
    for (let i = idx - 1; i >= 0; i -= 1) {
      const m = originales[i]!;
      if ((m.tipo ?? "compra") === "compra") {
        factor = factorCompra(m);
        break;
      }
    }
    if (factor === null) {
      const primera = originales.find((m) => (m.tipo ?? "compra") === "compra");
      factor = primera ? factorCompra(primera) : factorGlobal;
    }
    return factor;
  };
  let acciones = 0;
  let coste = 0;
  let realizado = 0;
  let dividendos = 0;
  let costeHistorico = 0;
  for (const m of visibles) {
    const tipo = m.tipo ?? "compra";
    if (tipo === "dividendo") {
      dividendos += Number(m.importe) || 0;
      continue;
    }
    const crudas = Number(m.acciones) || 0;
    const precioRaw = Number(m.precio) || 0;
    if (tipo === "venta") {
      const factor = factorParaVenta(indicePorId.get(m.id) ?? -1);
      const medio = acciones > 0 ? coste / acciones : 0;
      const vendidas = Math.min(crudas * factor, acciones);
      realizado += vendidas * (factor > 0 ? precioRaw / factor - medio : precioRaw - medio);
      coste -= vendidas * medio;
      acciones -= vendidas;
      if (acciones <= 1e-9) { acciones = 0; coste = 0; }
    } else {
      const ajustadaRaw = m.acciones_ajustadas;
      const ajustada = ajustadaRaw != null && Number.isFinite(Number(ajustadaRaw))
        ? Number(ajustadaRaw)
        : crudas * factorCompra(m);
      acciones += ajustada;
      coste += crudas * precioRaw;
      costeHistorico += crudas * precioRaw;
    }
  }
  const precio = precioActual(posicion);
  const valor = precio !== null ? precio * acciones : null;
  const medio = acciones > 0 ? coste / acciones : 0;
  const cerrada = acciones <= 0;
  const totalPct = cerrada
    ? (costeHistorico > 0 ? String(((realizado + dividendos) / costeHistorico) * 100) : null)
    : (valor !== null && precio !== null && medio > 0 ? String((precio / medio - 1) * 100) : null);
  return {
    ...posicion,
    compras: visibles.filter((m) => (m.tipo ?? "compra") === "compra"),
    movimientos: visibles,
    acciones: String(acciones),
    precio_medio: String(medio),
    coste_restante: String(coste),
    realizado: String(realizado),
    dividendos: String(dividendos),
    cerrada,
    valor: valor !== null ? String(valor) : null,
    total_pct: totalPct,
    peso: null,
  };
}

export type PuntoTres = { c: number; s: number; e: number | null; fecha: string | null };

/** Une las tres series del servidor por índice, como en la web: sin datos no hay punto. */
export function puntosDeSerie(serie: SerieApi | null | undefined): PuntoTres[] {
  if (!serie) return [];
  const n = Math.min(serie.c.length, serie.s.length);
  const puntos: PuntoTres[] = [];
  for (let i = 0; i < n; i += 1) {
    const c = parsearPct(serie.c[i]);
    const s = parsearPct(serie.s[i]);
    if (c === null || s === null) continue;
    // La estrategia viaja "" hasta que empieza: ese hueco es nulo, no cero.
    const e = serie.e.length > i ? parsearPct(serie.e[i]) : null;
    const fechaBruta = serie.d?.[i];
    puntos.push({ c, s, e, fecha: fechaBruta ?? null });
  }
  return puntos;
}

/** Último valor de cada serie, para la cifra y el bloque Comparar. */
export function puntoFinalSerie(serie: SerieApi | null | undefined): {
  c: number | null;
  s: number | null;
  e: number | null;
} {
  const puntos = puntosDeSerie(serie);
  const ultimo = puntos[puntos.length - 1];
  if (!ultimo) return { c: null, s: null, e: null };
  return { c: ultimo.c, s: ultimo.s, e: ultimo.e };
}

/** Diferencia en puntos contra la referencia: la estrategia enlazada si la hay, si no el S&P 500. */
export function diferenciaSerie(
  serie: SerieApi | null | undefined,
  conEstrategia: boolean,
): number | null {
  const fin = puntoFinalSerie(serie);
  if (fin.c === null) return null;
  if (conEstrategia && fin.e !== null && serie?.e) {
    // Estrategia que empezó tarde: se compara solo el tramo común a las dos.
    const primero = serie.e.findIndex((v) => parsearPct(v) !== null);
    if (primero > 0) {
      const cIni = parsearPct(serie.c[primero]);
      if (cIni !== null && (1 + cIni / 100) !== 0) {
        const tramo = ((1 + fin.c / 100) / (1 + cIni / 100) - 1) * 100;
        return tramo - fin.e;
      }
    }
    return fin.c - fin.e;
  }
  if (fin.s === null) return null;
  return fin.c - fin.s;
}

export type PrecioLista = { precio: number | null; hoy: number | null };

/** Estrategia enlazada sin serie: la cifra compara con el S&P 500 y hay que avisar. */
export function sinSerieEstrategia(serie: SerieApi | null | undefined, conEstrategia: boolean): boolean {
  if (!conEstrategia || !serie || serie.c.length === 0) return false;
  return puntoFinalSerie(serie).e === null;
}

/** Estrategias ofrecibles como referencia: los borradores no comparan todavía. */
export function estrategiasElegibles<T extends { estado?: string }>(estrategias: readonly T[]): T[] {
  return estrategias.filter((e) => e.estado !== "borrador");
}

/** Nombres que ya trae el detalle en cada posición, sin buscar por empresa. */
export function nombresDePosiciones(posiciones: readonly PosicionApi[]): Record<string, string> {
  const mapa: Record<string, string> = {};
  for (const posicion of posiciones) {
    const nombre = posicion.nombre?.trim();
    if (nombre) mapa[posicion.ticker.toUpperCase()] = nombre;
  }
  return mapa;
}

/** Nombres que ya trae la lista en sus precios, sin buscar por empresa. */
export function nombresDePrecios(precios: readonly PrecioTickerApi[] | null | undefined): Record<string, string> {
  const mapa: Record<string, string> = {};
  for (const precio of precios ?? []) {
    const nombre = precio.nombre?.trim();
    if (nombre) mapa[precio.ticker.toUpperCase()] = nombre;
  }
  return mapa;
}

/** Precios de la lista tal como los manda el resumen: precio y variación de hoy por empresa. */
export function preciosDeLista(
  precios: readonly PrecioTickerApi[] | null | undefined,
): Record<string, PrecioLista> {
  const mapa: Record<string, PrecioLista> = {};
  for (const precio of precios ?? []) {
    mapa[precio.ticker.toUpperCase()] = {
      precio: precio.precio != null && Number.isFinite(Number(precio.precio)) ? Number(precio.precio) : null,
      hoy: precio.hoy_pct != null && Number.isFinite(Number(precio.hoy_pct)) ? Number(precio.hoy_pct) : null,
    };
  }
  return mapa;
}

/** Precios vivos por ticker desde las posiciones ya leídas, como en la web. */
export function preciosDesdePosiciones(
  posiciones: readonly PosicionApi[],
): Record<string, PrecioLista> {
  const mapa: Record<string, PrecioLista> = {};
  for (const posicion of posiciones) {
    mapa[posicion.ticker.toUpperCase()] = {
      precio: precioActual(posicion),
      hoy: parsearPct(posicion.hoy_pct),
    };
  }
  return mapa;
}

/** Texto editable como en la web: sin separador de miles y con la coma o el punto del idioma. */
export function textoNumero(valor: string | number, locale: Locale): string {
  const n = Number(valor);
  if (!Number.isFinite(n)) return String(valor);
  return new Intl.NumberFormat(etiquetaLocale(locale), {
    maximumFractionDigits: 6,
    useGrouping: false,
  }).format(n);
}

/** Igual que en la web: acepta coma y punto decimales y miles en ambos formatos, y rechaza el resto. */
export function parsearDecimal(entrada: string, locale: "es" | "en" = "es"): number | null {
  let t = entrada.replace(/[\s$€£%]/g, "").trim();
  if (!t) return null;
  if (t.includes(",") && t.includes(".")) {
    if (t.lastIndexOf(",") > t.lastIndexOf(".")) t = t.replace(/\./g, "").replace(",", ".");
    else t = t.replace(/,/g, "");
  } else if (t.includes(",")) {
    if (t.split(",").length >= 3 && /^[+-]?[1-9]\d{0,2}(,\d{3})+$/.test(t)) t = t.replace(/,/g, "");
    else if (/^[+-]?\d+,\d+$/.test(t)) {
      // "1,250" a secas: miles en inglés, decimal con coma en español. Manda el idioma.
      if (/^[+-]?[1-9]\d{0,2},\d{3}$/.test(t) && locale === "en") t = t.replace(/,/g, "");
      else t = t.replace(",", ".");
    } else return null;
  } else if (t.includes(".")) {
    if (t.split(".").length >= 3 && /^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    else if (/^[+-]?\d+\.\d+$/.test(t)) {
      // "1.250" a secas: miles en español, decimal con punto en inglés. Manda el idioma.
      if (/^[+-]?[1-9]\d{0,2}\.\d{3}$/.test(t) && locale === "es") t = t.replace(/\./g, "");
    } else return null;
  } else if (!/^[+-]?\d+$/.test(t)) {
    return null;
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Forma de envío al servidor, como en la web: el texto ya normalizado en punto decimal. */
export function normalizarNumero(entrada: string, locale: "es" | "en" = "es"): string | null {
  const n = parsearDecimal(entrada, locale);
  if (n === null) return null;
  return String(n);
}

/** Hoy en el mercado, como en la web: America/New_York, porque la fecha de compra no sigue el móvil. */
export function hoyNY(ahora = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(ahora);
  } catch {
    return ahora.toISOString().slice(0, 10);
  }
}

export function fechaEsValida(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

export function fechaNoFutura(valor: string, hoy = hoyNY()): boolean {
  if (!fechaEsValida(valor) || valor > hoy || valor < "1970-01-01") return false;
  const diaSemana = new Date(`${valor}T00:00:00Z`).getUTCDay();
  return diaSemana >= 1 && diaSemana <= 5;
}

/** Cabe en numeric(18,6) y se escribe sin exponente: es lo que la BD acepta sin 500. */
export function numeroCabeEnCompra(entrada: string, locale: "es" | "en" = "es"): boolean {
  const n = parsearDecimal(entrada, locale);
  if (n === null || !(n > 0) || n >= 1e12) return false;
  const texto = String(n);
  if (texto.includes("e") || texto.includes("E")) return false;
  const decimales = texto.includes(".") ? texto.split(".")[1]!.length : 0;
  return decimales <= 6;
}

/** Compra enviable como en la web: cantidades que caben y fecha de bolsa válida. */
export function compraValida(
  acciones: string,
  precio: string,
  fecha: string,
  locale: "es" | "en" = "es",
): boolean {
  return numeroCabeEnCompra(acciones, locale) && numeroCabeEnCompra(precio, locale) && fechaNoFutura(fecha);
}

/** Movimiento enviable: la venta y la compra llevan acciones y precio; el dividendo, solo importe. */
export function movimientoValido(
  tipo: TipoMovimiento,
  datos: { acciones: string; precio: string; importe: string; fecha: string },
  locale: "es" | "en" = "es",
): boolean {
  return tipo === "dividendo"
    ? numeroCabeEnCompra(datos.importe, locale) && fechaNoFutura(datos.fecha)
    : compraValida(datos.acciones, datos.precio, datos.fecha, locale);
}

/** Totales de ventas y dividendos de la cartera, sumando lo realizado de cada posición. */
export function totalesRealizadoDividendos(posiciones: readonly PosicionApi[]): {
  realizado: number;
  dividendos: number;
} {
  return posiciones.reduce(
    (acc, p) => ({
      realizado: acc.realizado + (Number(p.realizado) || 0),
      dividendos: acc.dividendos + (Number(p.dividendos) || 0),
    }),
    { realizado: 0, dividendos: 0 },
  );
}

/** Última venta de la posición, para fechar el cierre sin inventar la fecha. */
export function ultimaVenta(posicion: PosicionCompat): CompraApi | undefined {
  const movs = movimientosDe(posicion);
  return [...movs].reverse().find((m) => (m.tipo ?? "compra") === "venta");
}

/** True si ocultar estos movimientos deja la posición sin ninguno: pendiente de borrado, no a cero. */
export function posicionPendienteBorrado(
  posicion: PosicionCompat,
  idsOcultos: ReadonlySet<string>,
): boolean {
  const movs = movimientosDe(posicion);
  return movs.length > 0 && movs.every((m) => idsOcultos.has(m.id));
}

/** Estado de la fila de coincidencias de la cartera: sin estrategia, cargando, error o lista. */
export function estadoCoincidencias(
  estrategiaId: string | null | undefined,
  hayDatos: boolean,
  error: boolean,
): "sin" | "cargando" | "error" | "listo" {
  if (!estrategiaId) return "sin";
  if (hayDatos) return "listo";
  return error ? "error" : "cargando";
}

/** True si la venta no tiene nada que vender: ticker sin posición abierta en la cartera. */
export function ventaSinTener(args: {
  tipo: TipoMovimiento;
  ticker: string | null;
  disponiblesProp: number | null | undefined;
  posiciones: readonly PosicionCompat[] | null | undefined;
  posicionElegida: PosicionCompat | null;
}): boolean {
  return args.tipo === "venta"
    && Boolean(args.ticker)
    && args.disponiblesProp == null
    && args.posiciones != null
    && (args.posicionElegida == null || Boolean(args.posicionElegida.cerrada));
}

/** Hoy en Nueva York retrocediendo el fin de semana: el defecto de una compra tiene que caber. */
export function ultimoDiaLaborableNY(ahora = new Date()): string {
  let dia = hoyNY(ahora);
  for (;;) {
    const fecha = new Date(`${dia}T00:00:00Z`);
    if (Number.isNaN(fecha.getTime())) return dia;
    const semana = fecha.getUTCDay();
    if (semana >= 1 && semana <= 5) return dia;
    dia = new Date(fecha.getTime() - 86_400_000).toISOString().slice(0, 10);
  }
}

/** Nombre enviable como en la web: de 1 a 60 caracteres tras recortar. */
export function nombreValido(nombre: string): boolean {
  const limpio = nombre.trim();
  return limpio.length > 0 && limpio.length <= 60;
}

const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Tipo del fichero por extensión: Android a veces anuncia el Excel como ms-excel generérico. */
export function tipoMimeFichero(nombre: string, mime?: string): string {
  const limpio = nombre.trim().toLowerCase();
  if (limpio.endsWith(".xlsx")) return MIME_XLSX;
  if (limpio.endsWith(".csv")) return "text/csv";
  return mime?.trim() ? mime.trim() : "application/octet-stream";
}

export function esFicheroImportable(nombre: string): boolean {
  return /\.(csv|xlsx)$/i.test(nombre.trim());
}

/** Multipart de la vista previa: el fetch de la app solo convierte partes Blob, no objetos uri. */
export function cuerpoImportacion(fichero: FicheroImportacion, carteraId?: string | null): FormData {
  const cuerpo = new FormData();
  cuerpo.append("fichero", fichero.contenido, fichero.name);
  // Con destino existente, la vista previa contrasta las ventas con lo que la cartera ya tenia.
  if (carteraId) cuerpo.append("cartera_id", carteraId);
  return cuerpo;
}

/** Clave de texto del error de fichero, con los mismos códigos que la web. */
export function claveErrorImportacion(codigo: string): string {
  switch (codigo) {
    case "fichero_grande":
    case "fichero_demasiado_grande":
      return "seguimiento_importar_error_fichero_grande";
    case "fichero_vacio":
      return "seguimiento_importar_error_vacio";
    case "demasiadas_filas":
      return "seguimiento_importar_error_demasiadas_filas";
    case "cabecera":
    case "cabecera_invalida":
      return "seguimiento_importar_error_cabecera";
    case "separador_ambiguo":
      return "seguimiento_importar_error_separador_ambiguo";
    case "separador":
    case "separador_no_detectado":
      return "seguimiento_importar_error_separador";
    default:
      return "seguimiento_importar_error_formato";
  }
}

/** Clave de texto del motivo de una fila, con los mismos códigos que la web. */
export function claveMotivoImportacion(motivo: string): string {
  switch (motivo) {
    case "ticker_desconocido":
      return "seguimiento_motivo_ticker_desconocido";
    case "numero_invalido":
      return "seguimiento_motivo_numero_invalido";
    case "valor_no_positivo":
      return "seguimiento_motivo_valor_no_positivo";
    case "fecha_invalida":
      return "seguimiento_motivo_fecha_invalida";
    case "fecha_futura":
      return "seguimiento_motivo_fecha_futura";
    case "venta_supera":
      return "seguimiento_motivo_venta_supera";
    case "split_omitido":
      return "seguimiento_motivo_split_omitido";
    case "venta_no_soportada":
      return "seguimiento_motivo_venta_no_soportada";
    case "dividendo_no_soportado":
      return "seguimiento_motivo_dividendo_no_soportado";
    case "tipo_no_soportado":
      return "seguimiento_motivo_tipo_no_soportado";
    case "numero_ambiguo":
      return "seguimiento_motivo_numero_ambiguo";
    case "duplicada":
      return "seguimiento_motivo_duplicada";
    case "limite":
      return "seguimiento_motivo_limite";
    default:
      return "seguimiento_motivo_desconocido";
  }
}

function partesYmd(ymd: string): [number, number, number] | null {
  if (!fechaEsValida(ymd)) return null;
  return [Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)), Number(ymd.slice(8, 10))];
}

/** Fecha local a mediodía para el selector nativo: sin saltos de día por zona horaria. */
export function fechaLocalDesdeYmd(ymd: string): Date | null {
  const partes = partesYmd(ymd);
  if (!partes) return null;
  return new Date(partes[0] as number, (partes[1] as number) - 1, partes[2] as number, 12);
}

export function ymdDesdeFechaLocal(fecha: Date): string {
  if (Number.isNaN(fecha.getTime())) return "";
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getDate()).padStart(2, "0");
  return `${fecha.getFullYear()}-${mes}-${dia}`;
}

/** Fecha UTC a mediodía: el selector de Android trabaja con días UTC. */
export function fechaUtcDesdeYmd(ymd: string): Date | null {
  const partes = partesYmd(ymd);
  if (!partes) return null;
  return new Date(Date.UTC(partes[0] as number, (partes[1] as number) - 1, partes[2] as number, 12));
}

/** Mueve el mes conservando el día si existe; nunca baja de enero de 1970. */
export function desplazarMes(ymd: string, meses: number): string {
  if (!fechaEsValida(ymd)) return ymd;
  const [anioTxt, mesTxt, diaTxt] = ymd.split("-");
  const total = (Number(anioTxt) * 12 + (Number(mesTxt) - 1)) + meses;
  let anio = Math.floor(total / 12);
  let mes = (total % 12) + 1;
  if (anio < 1970) {
    anio = 1970;
    mes = 1;
  }
  const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const dia = Math.min(Number(diaTxt), ultimoDia);
  const mm = String(mes).padStart(2, "0");
  const dd = String(dia).padStart(2, "0");
  return `${anio}-${mm}-${dd}`;
}

/** 42 celdas del mes empezando en lunes: null fuera del mes, para el calendario desplegado. */
export function celdasMes(ymdMes: string): (string | null)[] {
  if (!fechaEsValida(ymdMes)) return [];
  const [anioTxt, mesTxt] = ymdMes.split("-");
  const anio = Number(anioTxt);
  const mes = Number(mesTxt);
  const primero = new Date(Date.UTC(anio, mes - 1, 1));
  const desplazamiento = (primero.getUTCDay() + 6) % 7;
  const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const celdas: (string | null)[] = Array.from({ length: 42 }, () => null);
  for (let dia = 1; dia <= ultimoDia; dia += 1) {
    const dd = String(dia).padStart(2, "0");
    celdas[desplazamiento + dia - 1] = `${anio}-${String(mes).padStart(2, "0")}-${dd}`;
  }
  return celdas;
}

export function ymdDesdeFechaUtc(fecha: Date): string {
  if (Number.isNaN(fecha.getTime())) return "";
  const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getUTCDate()).padStart(2, "0");
  return `${fecha.getUTCFullYear()}-${mes}-${dia}`;
}

/** Fecha larga con día de semana para la lectura de la curva: con año si no es el actual. */
export function fechaLarga(ymd: string, locale: Locale): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!partes) return ymd;
  const fecha = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])));
  if (Number.isNaN(fecha.getTime())) return ymd;
  const conAnio = Number(partes[1]) !== new Date().getFullYear();
  return new Intl.DateTimeFormat(etiquetaLocale(locale), {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
    ...(conAnio ? { year: "numeric" as const } : {}),
  }).format(fecha);
}

export function fechaCorta(ymd: string, locale: Locale): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!partes) return ymd;
  const fecha = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])));
  if (Number.isNaN(fecha.getTime())) return ymd;
  return new Intl.DateTimeFormat(etiquetaLocale(locale), {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
    .format(fecha)
    .replace(".", "");
}
