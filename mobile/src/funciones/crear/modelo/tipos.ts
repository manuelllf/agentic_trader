import type { EmpresaCatalogo, ReglaConFrase } from "@/compartido/estrategia/frase";
import type { EscudoIn, RecetaEntrada } from "@/compartido/liga/estrategias";

export type ParametroRegla = {
  nombre: string;
  etiqueta: string;
  tipo: string;
  minimo: number | null;
  maximo: number | null;
  paso: number | null;
  defecto: number | string | null;
  opcional?: boolean;
  valores?: number[];
};

/** Regla del catálogo (clásico o ampliado). Hereda los campos de frase de ReglaConFrase. */
export type ReglaCatalogo = Omit<ReglaConFrase, "parametros"> & {
  grupo?: string;
  ofrecida?: boolean;
  empresas?: EmpresaCatalogo[];
  parametros: ParametroRegla[];
};

export type EstiloCatalogo = {
  clave: string;
  reglas: ReglaElegida[];
  pesos: Record<string, number>;
  n_empresas: number;
  reparto: string;
  max_por_sector: number;
};

export type Catalogo = {
  presets: Record<string, Record<string, number>>;
  estilos: EstiloCatalogo[];
  version: number;
  sectores: Record<string, string>;
  reglas: ReglaCatalogo[];
  pesos: { claves: string[]; etiquetas: Record<string, string>; maximo: number; paso: number };
  n_empresas: number[];
  repartos: string[];
  max_por_sector: number;
  max_excluidas: number;
};

/** Cifras del mercado por regla (GET /liga/catalogo/mercado): cuántas empresas pasa cada una sola. */
export type Mercado = {
  foto_id: number;
  notas_del: string | null;
  n: number;
  estilos: Record<string, { pasan: number; entran: number }>;
  reglas?: Record<string, { cobertura: number; mediana: number | null; histograma: number[]; sola: number }>;
  bandas?: Record<string, number>;
};

export type ReglaElegida = { clave: string; params: Record<string, unknown> };

/** Lo que el usuario está montando, tal como vive en el borrador y en la receta. */
export type Receta = {
  reglas: ReglaElegida[];
  excluidas: string[];
  pesos: Record<string, number>;
  n_empresas: number;
  reparto: string;
  max_por_sector: number;
  idea: string | null;
};

/** Empresa en el muro de empresas conocidas del estudio. */
export type EmpresaMuro = {
  ticker: string;
  nombre: string;
  estado: "entra" | "cumple" | "no";
};

/** Vista previa de la cartera (POST /liga/seleccion/preview), con los campos que usa la app. */
export type EmpresaElegida = {
  ticker: string;
  nombre: string | null;
  corto?: string | null;
  sector: string | null;
  peso: number;
  porque: string;
  nota?: number | null;
  mejor?: string | null;
  notas?: Record<string, number> | null;
};

export type AvisoCartera = {
  codigo: "caja" | "concentracion" | "sin_sector" | "pocas";
  huecos?: number;
  pct?: number;
  sector?: string | null;
  cuota?: number;
  n?: number;
};

export type PerfilCartera = import("@/compartido/estrategia/FrenteMercado").PerfilCartera;

export type PreviewSeleccion = {
  avisos?: AvisoCartera[];
  por_regla?: { clave: string; sola: number; sin_ella: number; detalle: string }[];
  catalogo_version: number;
  explicacion: string | null;
  estado: "disponible" | "incompleto" | "sin_datos";
  mensaje: string;
  evaluadas: number | null;
  perfil?: PerfilCartera | null;
  cumplen_reglas: number | null;
  seleccionadas: number | null;
  caja_pct: number | null;
  elegidas: EmpresaElegida[];
  conocidas?: EmpresaMuro[];
};

export type EmpresaBusqueda = {
  ticker: string;
  nombre: string | null;
  corto?: string | null;
  sector: string | null;
};

/** Elemento de propuesta devuelto por POST /liga/convertir con ampliado=true. */
export type PropuestaItem = {
  clave: string;
  params: Record<string, unknown>;
  fragmento: string | null;
  detalle: string;
  activa: boolean;
};

/** Respuesta normalizada de POST /liga/convertir (compatible con ampliado y clásico). */
export type PropuestaNormalizada = {
  items: PropuestaItem[];
  sinAplicar: string[];
  cumplen: number | null;
  nombres: Record<string, string>;
  quedan: number;
};

/** Lo que se guarda del borrador «nueva» en el servidor (ContenidoBorrador de la API). */
export type ContenidoBorrador = {
  nombre: string;
  idea: string;
  etapa: number;
  escudo: EscudoIn;
  receta: RecetaEntrada;
  interpretacion?: unknown[];
  visibilidad: "privada" | "publicada";
  declara_posiciones: "si" | "no" | null;
  cada_dia_1: "revisar" | "mantener";
};
