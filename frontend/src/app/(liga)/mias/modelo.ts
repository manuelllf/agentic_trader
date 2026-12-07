import type {
  BorradorGuardado,
  Estrategia,
  MercadoFicha,
  Posicion,
  RendimientoFicha,
  Ventana,
} from "@/lib/liga/api";
import type { EscudoValor } from "../_ui/Escudo";

export type EstadoPaginaMias = "jug" | "prox" | "lista" | "borr";
export type FiltroMias = "todas" | "apun" | "lista" | "borr";
export type PeriodoMias = "T" | "J";

export const ID_BORRADOR_NUEVA = "__nueva__";

export type ElementoMias = {
  id: string;
  esNueva: boolean;
  estado: EstadoPaginaMias;
  nombre: string;
  escudo: EscudoValor;
  cadaDia1: "revisar" | "mantener";
  recetaId: number | null;
  idea?: string;
  revisionBorrador?: number;
  estrategia?: Estrategia;
};

export type MovimientoEmpresa = {
  ticker: string;
  nombre: string;
  rentabilidad: number;
};

export type CambioRevision = {
  sale: { ticker: string; nombre: string; motivo: string | null };
  entra: { ticker: string; nombre: string; motivo: string | null };
};

export type PuntoRebasado = {
  e: number;
  s: number;
  dia: string;
  jornada: number | null;
};

export type DatosCurva = {
  caminoPropia: string;
  caminoArea: string;
  caminoSp: string;
  yPropiaPct: number;
  ySpPct: number;
  etiqPropiaPct: number;
  etiqSpPct: number;
  finalPropia: number;
  finalSp: number;
  diferencia: number;
};

const ORDEN_ESTADO: Record<EstadoPaginaMias, number> = {
  jug: 0,
  prox: 1,
  lista: 2,
  borr: 3,
};

export function estadoDeEstrategia(e: Pick<Estrategia, "estado" | "receta_id">): EstadoPaginaMias {
  if (e.estado === "jugando") return "jug";
  if (e.estado === "apuntada") return "prox";
  if (e.estado === "borrador" && e.receta_id != null) return "lista";
  return "borr";
}

/** Construye la lista ordenada de estrategias, incluyendo el borrador nuevo si tiene contenido. */
export function clasificarEstrategias(
  estrategias: readonly Estrategia[],
  borradorNueva: BorradorGuardado | null | undefined,
  nombreSinTitulo: string,
): ElementoMias[] {
  const lista: ElementoMias[] = estrategias.map((e) => ({
    id: e.id,
    esNueva: false,
    estado: estadoDeEstrategia(e),
    nombre: e.nombre,
    escudo: e.escudo,
    cadaDia1: e.cada_dia_1 === "mantener" ? "mantener" : "revisar",
    recetaId: e.receta_id,
    estrategia: e,
  }));

  if (borradorNueva?.contenido) {
    const c = borradorNueva.contenido;
    const idea = (c.idea ?? "").trim();
    const reglas = Array.isArray(c.receta?.reglas) ? c.receta.reglas : [];
    if (idea.length > 0 || reglas.length > 0) {
      lista.push({
        id: ID_BORRADOR_NUEVA,
        esNueva: true,
        estado: "borr",
        nombre: c.nombre?.trim() || nombreSinTitulo,
        escudo: c.escudo,
        cadaDia1: c.cada_dia_1 === "mantener" ? "mantener" : "revisar",
        recetaId: null,
        idea,
        revisionBorrador: borradorNueva.revision,
      });
    }
  }

  return lista.sort((a, b) => ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]);
}

/** Filtra las estrategias según el segmentado (Todas, Apuntadas, Listas, Borradores). */
export function filtrarEstrategias(
  elementos: readonly ElementoMias[],
  filtro: FiltroMias,
): ElementoMias[] {
  if (filtro === "todas") return [...elementos];
  if (filtro === "apun") return elementos.filter((e) => e.estado === "jug" || e.estado === "prox");
  return elementos.filter((e) => e.estado === filtro);
}

/** Detecta el primer cambio entre la cartera actual y la próxima en revisión mensual. */
export function cambioRevisionDe(ventana: Ventana | undefined | null): CambioRevision | null {
  if (!ventana?.proxima || ventana.proxima.length === 0) return null;
  const actuales = ventana.cartera ?? [];
  if (actuales.length === 0) return null;

  const tickersActuales = new Set(actuales.map((c) => c.ticker));
  const tickersProximas = new Set(ventana.proxima.map((c) => c.ticker));
  const saliente = actuales.find((c) => !tickersProximas.has(c.ticker));
  const entrante = ventana.proxima.find((c) => !tickersActuales.has(c.ticker));
  if (!saliente || !entrante) return null;

  const motivos = ventana.motivos ?? {};
  return {
    sale: {
      ticker: saliente.ticker,
      nombre: saliente.corto || saliente.nombre?.trim() || saliente.ticker,
      motivo: motivos[saliente.ticker] ?? null,
    },
    entra: {
      ticker: entrante.ticker,
      nombre: entrante.corto || entrante.nombre?.trim() || entrante.ticker,
      motivo: motivos[entrante.ticker] ?? null,
    },
  };
}

/** Calcula la empresa que más sube y la que menos de una cartera jugando. */
export function extremosCartera(
  posiciones: readonly Posicion[] | undefined,
  mercado: MercadoFicha | null | undefined,
): { mejor: MovimientoEmpresa; peor: MovimientoEmpresa } | null {
  if (!posiciones || posiciones.length === 0) return null;
  const empresas = mercado?.empresas ?? {};
  const conDato: MovimientoEmpresa[] = [];

  for (const p of posiciones) {
    const datoMercado = empresas[p.ticker];
    const valor = datoMercado?.rentabilidad != null
      ? Number(datoMercado.rentabilidad)
      : p.retorno != null
        ? Number(p.retorno)
        : NaN;
    if (!Number.isFinite(valor)) continue;
    conDato.push({
      ticker: p.ticker,
      nombre: p.nombre?.trim() || p.ticker,
      rentabilidad: valor,
    });
  }

  if (conDato.length === 0) return null;
  conDato.sort((a, b) => b.rentabilidad - a.rentabilidad);
  return { mejor: conDato[0]!, peor: conDato[conDato.length - 1]! };
}

const MARGEN = 14;
const SEPARACION_MIN_PCT = 17;

/** Rebasea una serie al inicio del tramo elegido («T» total o «J» última semana). */
export function tramoSerie(
  serie: RendimientoFicha["serie"] | undefined,
  periodo: PeriodoMias,
): PuntoRebasado[] {
  if (!serie || serie.length < 2) return [];
  let corte = serie;
  if (periodo === "J") {
    const jornadas = serie.map((p) => p.jornada).filter((j): j is number => typeof j === "number");
    if (jornadas.length > 0) {
      const ultima = Math.max(...jornadas);
      const primerIdx = serie.findIndex((p) => p.jornada === ultima);
      const desde = primerIdx > 0 ? primerIdx - 1 : Math.max(0, serie.length - 6);
      corte = serie.slice(desde);
    } else {
      corte = serie.slice(Math.max(0, serie.length - 6));
    }
  }
  if (corte.length < 2) return [];
  const base = corte[0]!;
  const baseE = 1 + base.estrategia / 100;
  const baseS = 1 + base.sp500 / 100;
  if (baseE <= 0 || baseS <= 0) return [];
  return corte.map((p) => ({
    e: ((1 + p.estrategia / 100) / baseE - 1) * 100,
    s: ((1 + p.sp500 / 100) / baseS - 1) * 100,
    dia: p.dia,
    jornada: p.jornada ?? null,
  }));
}

function trazoCurva(
  valores: readonly number[],
  ancho: number,
  alto: number,
  min: number,
  max: number,
): string {
  if (valores.length < 2) return "";
  const rango = max - min || 1;
  const puntos = valores.map((v, i) => [
    (i * ancho) / (valores.length - 1),
    MARGEN + ((max - v) * (alto - 2 * MARGEN)) / rango,
  ] as const);
  const en = (i: number) => puntos[Math.max(0, Math.min(puntos.length - 1, i))]!;
  return puntos
    .map(([x, y], i) => {
      if (i === 0) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
      const a = en(i - 2);
      const b = en(i - 1);
      const d = en(i + 1);
      const t = 7;
      const c1x = b[0] + (x - a[0]) / t;
      const c1y = b[1] + (y - a[1]) / t;
      const c2x = x - (d[0] - b[0]) / t;
      const c2y = y - (d[1] - b[1]) / t;
      return `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join("");
}

/** Calcula los caminos SVG y posiciones de etiquetas para la curva de Mías. */
export function calcularCurva(
  puntos: readonly PuntoRebasado[],
  ancho = 320,
  alto = 160,
): DatosCurva | null {
  if (puntos.length < 2) return null;
  const ys = puntos.flatMap((p) => [p.e, p.s]);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const rango = max - min || 1;

  const caminoPropia = trazoCurva(puntos.map((p) => p.e), ancho, alto, min, max);
  const caminoSp = trazoCurva(puntos.map((p) => p.s), ancho, alto, min, max);
  const caminoArea = `${caminoPropia}L${ancho} ${alto}L0 ${alto}Z`;

  const ultimo = puntos[puntos.length - 1]!;
  const yPct = (v: number) => ((MARGEN + ((max - v) * (alto - 2 * MARGEN)) / rango) * 100) / alto;
  const yPropiaPct = yPct(ultimo.e);
  const ySpPct = yPct(ultimo.s);

  let ye = yPropiaPct;
  let ysPct = ySpPct;
  if (Math.abs(ye - ysPct) < SEPARACION_MIN_PCT) {
    const medio = (ye + ysPct) / 2;
    const dir = ye <= ysPct ? 1 : -1;
    ye = medio - (SEPARACION_MIN_PCT / 2) * dir;
    ysPct = medio + (SEPARACION_MIN_PCT / 2) * dir;
  }
  const acotar = (v: number) => Math.max(8, Math.min(92, v));

  return {
    caminoPropia,
    caminoArea,
    caminoSp,
    yPropiaPct,
    ySpPct,
    etiqPropiaPct: acotar(ye),
    etiqSpPct: acotar(ysPct),
    finalPropia: ultimo.e,
    finalSp: ultimo.s,
    diferencia: ultimo.e - ultimo.s,
  };
}

export function formatearDiaHora(
  iso: string | Date,
  locale: "es" | "en",
): { diaSemana: string; hora: string } | null {
  const fecha = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(fecha.getTime())) return null;
  const diaSemana = new Intl.DateTimeFormat(locale, { weekday: "long" }).format(fecha);
  const hora = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: false }).format(fecha);
  return { diaSemana, hora };
}

export function formatearDiaMesNumero(ymd: string, locale: "es" | "en"): string | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!partes) return null;
  const fecha = new Date(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]));
  if (Number.isNaN(fecha.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric" }).format(fecha);
}

/** Cierre del mercado de Nueva York (16:00 ET) para un día YYYY-MM-DD, con el horario de verano de EE. UU. (como la app). */
export function cierreMercadoNY(ymd: string): Date | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!partes) return null;
  // 21:00 UTC son las 16:00 en invierno; se corrige con la hora real de America/New_York.
  const base = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]), 21, 0, 0));
  if (Number.isNaN(base.getTime())) return null;
  try {
    const horaNY = Number(new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York", hour12: false, hour: "2-digit",
    }).formatToParts(base).find((p) => p.type === "hour")?.value ?? 16);
    return new Date(base.getTime() + (16 - horaNY) * 3_600_000);
  } catch {
    return base;
  }
}
