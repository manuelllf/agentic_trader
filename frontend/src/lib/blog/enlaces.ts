import type { ClaveCalculadora } from "@/app/(liga)/calculadoras/catalogo";
import type { PantallaId } from "@/app/(liga)/pantallas/catalogo";

export type HerramientasArticulo = { calculadora?: ClaveCalculadora; pantalla?: PantallaId };

// Qué herramienta sigue a cada artículo. Los enlaces de vuelta salen de este mismo mapa.
export const HERRAMIENTAS_POR_ARTICULO: Readonly<Record<string, HerramientasArticulo>> = {
  "nvda-10q-retraso": { pantalla: "semi" },
  "broadcom-q4-fy26": { pantalla: "semi" },
  "micron-q1-fy27": { pantalla: "semi" },
  "alpha-vendio-nvda": { pantalla: "semi" },
  "adobe-q4-fy26": { pantalla: "software" },
  "oracle-q2-fy27": { pantalla: "software" },
  "costco-q1-fy27": { pantalla: "top500" },
  "fed-subida-tipos-dic2026": { pantalla: "financieras" },
  "pocas-acciones-ganan-todo-indice": { calculadora: "activos", pantalla: "top500" },
  "activos-vs-sp500": { calculadora: "activos", pantalla: "top500" },
  "comisiones-fondos-importan": { calculadora: "comisiones" },
  "gestion-activa-aritmetica-sharpe": { calculadora: "comisiones" },
  "rentabilidad-anual-buena": { calculadora: "rentabilidad" },
  "inflacion-dinero-parado-poder-adquisitivo": { calculadora: "rentabilidad" },
  "como-medimos-rentabilidad": { calculadora: "rentabilidad" },
  "interes-compuesto-duplicar-dinero": { calculadora: "interes" },
  "ahorro-mensual-objetivo": { calculadora: "objetivo" },
  "regla-4-fire": { calculadora: "fire" },
  "independencia-financiera-tasa-de-ahorro": { calculadora: "fire" },
};

export function herramientasDe(slug: string): HerramientasArticulo {
  return Object.hasOwn(HERRAMIENTAS_POR_ARTICULO, slug) ? HERRAMIENTAS_POR_ARTICULO[slug] : {};
}

export function slugsDeCalculadora(clave: ClaveCalculadora): string[] {
  return Object.keys(HERRAMIENTAS_POR_ARTICULO).filter((s) => HERRAMIENTAS_POR_ARTICULO[s].calculadora === clave);
}

export function slugsDePantalla(id: PantallaId): string[] {
  return Object.keys(HERRAMIENTAS_POR_ARTICULO).filter((s) => HERRAMIENTAS_POR_ARTICULO[s].pantalla === id);
}
