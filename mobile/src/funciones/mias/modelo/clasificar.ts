import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import type {
  BorradorNuevaApi,
  CambioRevision,
  ElementoMias,
  EstadoPaginaMias,
  EstrategiaApi,
  FiltroMias,
  MercadoMias,
  MovimientoEmpresa,
  PosicionMias,
  VentanaApi,
} from "./tipos";

export const ID_BORRADOR_NUEVA = "__nueva__";

const ORDEN_ESTADO: Record<EstadoPaginaMias, number> = {
  jug: 0,
  prox: 1,
  lista: 2,
  borr: 3,
};

/** Clasifica una estrategia de la API según las reglas del encargo. */
export function estadoDeEstrategia(e: Pick<EstrategiaApi, "estado" | "receta_id">): EstadoPaginaMias {
  if (e.estado === "jugando") return "jug";
  if (e.estado === "apuntada") return "prox";
  if (e.estado === "borrador" && e.receta_id != null) return "lista";
  return "borr";
}

/** Construye la lista ordenada de páginas de Mías, incluyendo el borrador «nueva» si tiene contenido. */
export function clasificarEstrategias(
  estrategias: readonly EstrategiaApi[],
  borradorNueva: BorradorNuevaApi | null | undefined,
  nombreSinTitulo: string,
): ElementoMias[] {
  const lista: ElementoMias[] = estrategias.map((e) => ({
    id: e.id,
    esNueva: false,
    estado: estadoDeEstrategia(e),
    nombre: e.nombre,
    escudo: escudoDeApi(e.escudo),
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
        escudo: escudoDeApi(c.escudo),
        cadaDia1: c.cada_dia_1 === "mantener" ? "mantener" : "revisar",
        recetaId: null,
        idea,
        revisionBorrador: borradorNueva.revision,
        reglasBorrador: reglas.map((r) => ({
          clave: String(r.clave),
          params: (r.params ?? {}) as Record<string, unknown>,
        })),
      });
    }
  }

  return lista.sort((a, b) => ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]);
}

/** Filtra las páginas según el segmentado superior (Todas, Apuntadas, Listas, Borradores). */
export function filtrarEstrategias(
  elementos: readonly ElementoMias[],
  filtro: FiltroMias,
): ElementoMias[] {
  if (filtro === "todas") return [...elementos];
  if (filtro === "apun") return elementos.filter((e) => e.estado === "jug" || e.estado === "prox");
  return elementos.filter((e) => e.estado === filtro);
}

/** Detecta el primer cambio entre la cartera actual y la próxima en fin de mes. */
export function cambioRevisionDe(ventana: VentanaApi | undefined | null): CambioRevision | null {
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
  posiciones: readonly PosicionMias[] | undefined,
  mercado: MercadoMias | null | undefined,
): { mejor: MovimientoEmpresa; peor: MovimientoEmpresa } | null {
  if (!posiciones || posiciones.length === 0) return null;
  const empresas = mercado?.empresas ?? {};
  const conDato: MovimientoEmpresa[] = [];

  for (const p of posiciones) {
    const datoMercado = empresas[p.ticker];
    const valor =
      datoMercado?.rentabilidad != null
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
  return {
    mejor: conDato[0]!,
    peor: conDato[conDato.length - 1]!,
  };
}
