// Lectura en servidor del snapshot público de pantallas; si la API falla devuelve null para no inventar datos.
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export interface PantallaMeta {
  clave: string;
  slug_es: string;
  slug_en: string;
  familia: string;
  titulo_es: string;
  titulo_en: string;
  regla_es: string;
  regla_en: string;
  orden_es: string;
  orden_en: string;
  disponible: boolean;
  motivo_es: string | null;
  motivo_en: string | null;
  relacionadas: string[];
}

export interface FilaPantalla {
  ticker: string;
  nombre: string | null;
  sector: string | null;
  nota: number;
  nota_previa: number | null;
  delta: number | null;
  nueva: boolean | null;
  per: number | null;
  per_percentil: number | null;
  metricas: Record<string, number | string>;
}

export interface ResumenPantalla {
  total_puntuadas: number;
  total_pasan: number;
  per_mediana: number | null;
  per_mercado_mediana: number | null;
  per_grupo_mediana: number | null;
  per_vs_mercado_pct: number | null;
  total_entradas: number;
  total_salidas: number;
  con_anterior: boolean;
  comparadas: number | null;
  subieron: number | null;
  bajaron: number | null;
  cambio_mediano: number | null;
  mayor_movimiento: { ticker: string; delta: number; previa: number | null; actual: number | null } | null;
  posiciones_filas: number | null;
  posiciones_empresas: number | null;
  posiciones_inscripciones: number | null;
}

export interface SnapshotPantalla {
  scan_fecha: string;
  scan_at: string;
  resumen: ResumenPantalla;
  filas: FilaPantalla[];
  entradas: FilaPantalla[];
  salidas: FilaPantalla[];
}

export interface DetallePantalla {
  pantalla: PantallaMeta;
  snapshot: SnapshotPantalla | null;
}

export interface PantallaIndexItem extends PantallaMeta {
  tiene_snapshot: boolean;
  scan_fecha: string | null;
  resumen: ResumenPantalla | null;
  primera_fila: FilaPantalla | null;
  segunda_fila: FilaPantalla | null;
}

export interface IndicePantallas {
  ultimo_escaneo: string | null;
  pantallas: PantallaIndexItem[];
}

export async function leerIndicePantallas(): Promise<IndicePantallas | null> {
  const r = await fetch(`${API_URL}/liga/publico/pantallas`, { next: { revalidate: 600 } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Screener API unavailable");
  return (await r.json()) as IndicePantallas;
}

export async function leerDetallePantalla(slug: string): Promise<DetallePantalla | null> {
  const r = await fetch(`${API_URL}/liga/publico/pantallas/${encodeURIComponent(slug)}`, {
    next: { revalidate: 600 },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Screener API unavailable");
  return (await r.json()) as DetallePantalla;
}
