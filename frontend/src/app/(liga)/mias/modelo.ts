import type {
  BorradorGuardado,
  Estrategia,
  MercadoFicha,
  Posicion,
  Ventana,
} from "@/lib/liga/api";
import type { EscudoValor } from "../_ui/Escudo";

export type EstadoPaginaMias = "jug" | "prox" | "lista" | "borr";
export type FiltroMias = "todas" | "apun" | "lista" | "borr";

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
