import type { components } from "@vennett/liga-contrato/liga";
import type { EscudoValor } from "@/compartido/ui/escudoDatos";
import type { ReglaConFrase, ReglaDeReceta } from "@/compartido/estrategia/frase";

export type EstrategiaApi = components["schemas"]["EstrategiaOut"];
export type VentanaApi = components["schemas"]["VentanaOut"] & {
  motivos?: Record<string, string> | null;
};
export type EmpresaVentanaApi = components["schemas"]["EmpresaVentanaOut"];
export type FichaApi = components["schemas"]["FichaOut"];
export type RecetaApi = components["schemas"]["RecetaOut"];
export type BorradorNuevaApi = components["schemas"]["BorradorOut"];

export type PosicionMias = components["schemas"]["PosicionOut"] & {
  nombre?: string | null;
  precio?: number | string | null;
  retorno?: number | string | null;
};

export type PuntoSerie = {
  dia: string;
  estrategia: number;
  sp500: number;
  provisional?: boolean;
  salto?: boolean;
  jornada?: number | null;
};

export type RendimientoMias = {
  estado?: string;
  serie?: PuntoSerie[];
};

export type MercadoMias = {
  rentabilidad?: number | null;
  sp500?: number | null;
  diferencia?: number | null;
  empresas?: Record<string, { precio?: number | null; rentabilidad?: number | null; dia?: string | null } | null>;
};

export type EmpresaPreviewMias = components["schemas"]["EmpresaPreviewOut"] & {
  corto?: string | null;
};

export type CatalogoAmpliadoMias = {
  reglas: ReglaConFrase[];
  sectores: Record<string, string>;
};

export type FiltroMias = "todas" | "apun" | "lista" | "borr";
export type EstadoPaginaMias = "jug" | "prox" | "lista" | "borr";
export type PeriodoMias = "T" | "J";

export type ElementoMias = {
  /** Identificador de la estrategia, o "__nueva__" para el borrador del servidor. */
  id: string;
  esNueva: boolean;
  estado: EstadoPaginaMias;
  nombre: string;
  escudo: EscudoValor;
  cadaDia1: "revisar" | "mantener";
  recetaId: number | null;
  /** Idea de borrador (para borrador «nueva» o cuando viene en la receta). */
  idea?: string | null;
  /** Reglas del borrador «nueva» si aún no tiene estrategia. */
  reglasBorrador?: ReglaDeReceta[];
  /** Revisión del borrador «nueva» para poder borrarlo en el servidor. */
  revisionBorrador?: number;
  /** Objeto original de la API si corresponde a una estrategia guardada. */
  estrategia?: EstrategiaApi;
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
