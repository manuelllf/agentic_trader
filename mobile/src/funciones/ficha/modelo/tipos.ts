import type { components } from "@vennett/liga-contrato/liga";
import type { ReglaConFrase } from "@/compartido/estrategia/frase";

export type FichaApi = components["schemas"]["FichaOut"];
export type JornadaFicha = components["schemas"]["JornadaFichaOut"];
export type PosicionFicha = components["schemas"]["PosicionOut"] & {
  precio?: number | string | null;
  retorno?: number | string | null;
  entrada_precio?: number | string | null;
  salida_dia?: string | null;
  salida_precio?: number | string | null;
};
export type RecetaFicha = components["schemas"]["RecetaOut"];

export type PuntoSerie = {
  dia: string;
  estrategia: number;
  sp500: number;
  provisional: boolean;
  salto?: boolean;
  jornada?: number | null;
  jornada_total?: number | null;
};

export type MetricasRendimiento = {
  sharpe: number | null;
  sortino: number | null;
  volatilidad: number | null;
  max_drawdown: number | null;
  observaciones: number;
};

export type ReglaVerificada = {
  clave: string;
  titulo: string;
  cumple: boolean | null;
  motivo: string | null;
};

export type EvidenciaFormacion = {
  formacion: {
    inscripcion_id: number;
    jornada_id: number;
    jornada_numero: number;
    jornada_total: number;
    desde: string;
    hasta: string;
    metodo: "seleccion" | "mantenida";
    receta_id: number | null;
    receta_vigente: boolean;
    estado_foto: "disponible" | "sin_datos";
    estado_reglas: "disponible" | "sin_datos" | "version_no_soportada";
    idea: string | null;
    pregunta: string | null;
    pesos: Record<string, number> | null;
    reglas: { clave: string; titulo: string; detalle: string }[];
    n_empresas: number | null;
    reparto: string | null;
    max_por_sector: number | null;
  };
  posiciones: {
    ticker: string;
    peso: number;
    origen: "seleccion" | "mantenida";
    reglas: ReglaVerificada[];
    rendimiento: {
      estado: "disponible" | "sin_datos";
      desde: string;
      hasta: string | null;
      rentabilidad_pct: number | null;
      sp500_pct: number | null;
      diferencia_pp: number | null;
      incompleta: boolean;
    };
  }[];
  cambios: {
    desde_inscripcion_id: number | null;
    metodologia_cambio: boolean | null;
    entradas: string[];
    salidas: {
      ticker: string;
      causa: "metodologia_cambiada" | "regla_no_cumplida" | "sigue_elegible_sin_entrar" | "no_disponible" | "excluida_manual";
      reglas: ReglaVerificada[];
    }[];
  } | null;
};

export type Quitada = {
  ticker: string;
  /** Primera jornada formada sin ella; null si aún no ha llegado. */
  jornada: number | null;
  rentabilidad: number | null;
  estrategia: number | null;
  /** Puntos que te ha dado quitarla; solo si estaba en cartera. */
  puntos: number | null;
};

export type RendimientoFicha = {
  estado: "disponible" | "sin_datos" | "privado";
  metodologia: string;
  oficial_hasta: string | null;
  provisional_hasta: string | null;
  incompleta?: boolean;
  evidencia?: EvidenciaFormacion | null;
  /** Precio medio de compra de cada empresa, en dólares de hoy. */
  compras?: Record<string, number>;
  /** Empresas que quitó quien lleva la estrategia (solo le llegan a esa persona). */
  quitadas?: Quitada[];
  serie: PuntoSerie[];
  metricas: MetricasRendimiento | null;
  /** Qué sumó o restó cada empresa en la última jornada; `null` si falta algún precio. */
  aportes?: AportesFicha | null;
};

export type AportesFicha = {
  numero: number;
  total: number | null;
  oficial: boolean;
  dia: string;
  rentabilidad: number;
  filas: { ticker: string; peso: number; rentabilidad: number; aporte: number }[];
};

export type MercadoFicha = {
  desde: string;
  dia: string;
  consultado: string | null;
  en_vivo: boolean;
  rentabilidad: number | null;
  sp500: number | null;
  diferencia: number | null;
  empresas: Record<string, { precio: number | null; rentabilidad: number | null; dia: string | null } | null>;
};

export type CasaMetodologia = {
  resumen: string;
  pasos: { titulo: string; texto: string }[];
};

export type ParametroReglaFicha = {
  nombre: string;
  tipo?: string;
  defecto: unknown;
  valores?: number[] | null;
  minimo?: number | null;
  maximo?: number | null;
};

export type ReglaCatalogoFicha = Omit<ReglaConFrase, "parametros"> & { parametros: ParametroReglaFicha[] };

export type CatalogoFicha = {
  reglas: ReglaCatalogoFicha[];
  sectores: Record<string, string>;
};
