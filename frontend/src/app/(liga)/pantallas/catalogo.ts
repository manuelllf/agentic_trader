export type FamiliaPantalla = "sector" | "combinada" | "ranking";

export type PantallaId =
  | "semi"
  | "software"
  | "salud"
  | "industriales"
  | "energia"
  | "financieras"
  | "per_bajo"
  | "roe"
  | "pequenas"
  | "medianas"
  | "margen"
  | "crecimiento"
  | "caja"
  | "top500"
  | "low500"
  | "subidas"
  | "bajadas"
  | "mas_usadas";

export interface PantallaCatalogo {
  id: PantallaId;
  slug: string;
  slugEn: string;
  familia: FamiliaPantalla;
  disponible: boolean;
  relacionadas: readonly string[];
}

export const FAMILIAS: readonly {
  clave: FamiliaPantalla; claveTitulo: string; claveSub: string; sufijosHd: readonly string[];
}[] = [
  {
    clave: "sector", claveTitulo: "pantalla_familia_sector", claveSub: "pantalla_familia_sector_sub",
    sufijosHd: ["lista", "pasan", "medgrupo", "masbarata"],
  },
  {
    clave: "combinada", claveTitulo: "pantalla_familia_combinada",
    claveSub: "pantalla_familia_combinada_sub",
    sufijosHd: ["lista", "pasan", "permed", "primera"],
  },
  {
    clave: "ranking", claveTitulo: "pantalla_familia_ranking", claveSub: "pantalla_familia_ranking_sub",
    sufijosHd: ["lista", "universo", "dato", "lider"],
  },
];

export const PANTALLAS: readonly PantallaCatalogo[] = [
  {
    id: "semi", slug: "semiconductores-baratas-sector",
    slugEn: "cheapest-semiconductor-stocks-vs-sector", familia: "sector", disponible: true,
    relacionadas: ["software-infravalorado-por-per", "salud-infravalorada", "industriales-infravaloradas"],
  },
  {
    id: "software", slug: "software-infravalorado-por-per",
    slugEn: "undervalued-software-stocks-by-pe", familia: "sector", disponible: true,
    relacionadas: ["semiconductores-baratas-sector", "salud-infravalorada", "crecimiento-rapido-rentable"],
  },
  {
    id: "salud", slug: "salud-infravalorada",
    slugEn: "undervalued-healthcare-stocks", familia: "sector", disponible: true,
    relacionadas: ["industriales-infravaloradas", "energia-infravalorada", "financieras-infravaloradas"],
  },
  {
    id: "industriales", slug: "industriales-infravaloradas",
    slugEn: "undervalued-industrial-stocks", familia: "sector", disponible: true,
    relacionadas: ["energia-infravalorada", "financieras-infravaloradas", "alta-rentabilidad-baja-deuda"],
  },
  {
    id: "energia", slug: "energia-infravalorada",
    slugEn: "undervalued-energy-stocks", familia: "sector", disponible: true,
    relacionadas: ["financieras-infravaloradas", "pequenas-rentables", "mucho-caja-poca-deuda"],
  },
  {
    id: "financieras", slug: "financieras-infravaloradas",
    slugEn: "undervalued-financial-stocks", familia: "sector", disponible: true,
    relacionadas: ["salud-infravalorada", "industriales-infravaloradas", "acciones-per-bajo-eeuu"],
  },
  {
    id: "per_bajo", slug: "acciones-per-bajo-eeuu",
    slugEn: "low-pe-us-stocks", familia: "combinada", disponible: true,
    relacionadas: ["alta-rentabilidad-baja-deuda", "per-bajo-margen-alto", "mayores-subidas-nota-mes"],
  },
  {
    id: "roe", slug: "alta-rentabilidad-baja-deuda",
    slugEn: "high-roe-low-debt-us-stocks", familia: "combinada", disponible: true,
    relacionadas: ["pequenas-rentables", "mucho-caja-poca-deuda", "medianas-de-calidad"],
  },
  {
    id: "pequenas", slug: "pequenas-rentables",
    slugEn: "profitable-small-cap-stocks", familia: "combinada", disponible: true,
    relacionadas: ["medianas-de-calidad", "crecimiento-rapido-rentable", "mucho-caja-poca-deuda"],
  },
  {
    id: "medianas", slug: "medianas-de-calidad",
    slugEn: "high-quality-mid-cap-stocks", familia: "combinada", disponible: true,
    relacionadas: ["alta-rentabilidad-baja-deuda", "per-bajo-margen-alto", "mayores-subidas-nota-mes"],
  },
  {
    id: "margen", slug: "per-bajo-margen-alto",
    slugEn: "low-pe-high-margin-stocks", familia: "combinada", disponible: true,
    relacionadas: ["acciones-per-bajo-eeuu", "alta-rentabilidad-baja-deuda", "crecimiento-rapido-rentable"],
  },
  {
    id: "crecimiento", slug: "crecimiento-rapido-rentable",
    slugEn: "fast-growing-profitable-us-stocks", familia: "combinada", disponible: true,
    relacionadas: ["pequenas-rentables", "per-bajo-margen-alto", "medianas-de-calidad"],
  },
  {
    id: "caja", slug: "mucho-caja-poca-deuda",
    slugEn: "cash-rich-low-debt-stocks", familia: "combinada", disponible: true,
    relacionadas: ["alta-rentabilidad-baja-deuda", "medianas-de-calidad", "pequenas-rentables"],
  },
  {
    id: "top500", slug: "mejores-sp500",
    slugEn: "top-rated-sp500-stocks", familia: "ranking", disponible: true,
    relacionadas: ["mayores-subidas-nota-mes", "mayores-bajadas-nota-mes", "mas-usadas-estrategias-vennett"],
  },
  {
    id: "low500", slug: "peores-sp500",
    slugEn: "lowest-rated-sp500-stocks", familia: "ranking", disponible: true,
    relacionadas: ["mayores-subidas-nota-mes", "mayores-bajadas-nota-mes", "mas-usadas-estrategias-vennett"],
  },
  {
    id: "subidas", slug: "mayores-subidas-nota-mes",
    slugEn: "biggest-score-upgrades-this-month", familia: "ranking", disponible: true,
    relacionadas: ["mayores-bajadas-nota-mes", "mas-usadas-estrategias-vennett", "acciones-per-bajo-eeuu"],
  },
  {
    id: "bajadas", slug: "mayores-bajadas-nota-mes",
    slugEn: "biggest-score-downgrades-this-month", familia: "ranking", disponible: true,
    relacionadas: ["mayores-subidas-nota-mes", "mas-usadas-estrategias-vennett", "acciones-per-bajo-eeuu"],
  },
  {
    id: "mas_usadas", slug: "mas-usadas-estrategias-vennett",
    slugEn: "most-used-stocks-in-vennett-strategies", familia: "ranking", disponible: true,
    relacionadas: ["mayores-subidas-nota-mes", "mayores-bajadas-nota-mes", "acciones-per-bajo-eeuu"],
  },
];

// Orden del directorio en el índice; el catálogo conserva su orden de registro.
export const ORDEN_INDICE: readonly PantallaId[] = [
  "semi", "software", "salud", "industriales", "energia", "financieras",
  "medianas", "roe", "crecimiento", "pequenas", "margen", "caja", "per_bajo",
  "top500", "low500", "subidas", "bajadas", "mas_usadas",
];

export function pantallaPorSlug(slug: string): PantallaCatalogo | undefined {
  return PANTALLAS.find((p) => p.slug === slug || p.slugEn === slug);
}

export function pantallaPorSlugEs(slug: string): PantallaCatalogo | undefined {
  return PANTALLAS.find((p) => p.slug === slug);
}

export function claveTexto(id: PantallaId, campo: "titulo" | "descripcion"): string {
  return `pantalla_${id}_${campo}`;
}

export function claveMetaTitulo(id: PantallaId): string {
  return `pantalla_${id}_meta_titulo`;
}

export function claveCorto(id: PantallaId): string {
  return `pantalla_${id}_corto`;
}

export function claveReglaCorta(id: PantallaId): string {
  return `pantalla_${id}_regla_corta`;
}
