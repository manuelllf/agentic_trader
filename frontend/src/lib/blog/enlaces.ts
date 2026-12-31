import type { ClaveCalculadora } from "@/app/(liga)/calculadoras/catalogo";
import type { PantallaId } from "@/app/(liga)/pantallas/catalogo";

export type HerramientasArticulo = { calculadoras?: readonly ClaveCalculadora[]; pantalla?: PantallaId };

// Qué herramientas siguen a cada artículo. Los enlaces de vuelta salen de aquí y en este orden:
// solo se ven los tres primeros de cada herramienta, así que lo reciente va antes.
export const HERRAMIENTAS_POR_ARTICULO: Readonly<Record<string, HerramientasArticulo>> = {
  "micron-q1-fy27": { pantalla: "semi" },
  "nvda-10q-retraso": { pantalla: "semi" },
  "broadcom-q4-fy26": { pantalla: "semi" },
  "alpha-vendio-nvda": { pantalla: "semi" },
  "oracle-q2-fy27": { pantalla: "software" },
  "adobe-q4-fy26": { pantalla: "software" },
  "costco-q1-fy27": { pantalla: "top500" },
  "fed-subida-tipos-dic2026": { pantalla: "financieras" },
  "pocas-acciones-ganan-todo-indice": { calculadoras: ["activos"], pantalla: "top500" },
  "activos-vs-sp500": { calculadoras: ["activos"], pantalla: "top500" },
  "comisiones-fondos-importan": { calculadoras: ["comisiones"] },
  "gestion-activa-aritmetica-sharpe": { calculadoras: ["comisiones"] },
  "rentabilidad-anual-buena": { calculadoras: ["rentabilidad", "comisiones"] },
  "inflacion-dinero-parado-poder-adquisitivo": { calculadoras: ["rentabilidad"] },
  "como-medimos-rentabilidad": { calculadoras: ["rentabilidad"] },
  "interes-compuesto-duplicar-dinero": { calculadoras: ["interes", "comisiones"] },
  "ahorro-mensual-objetivo": { calculadoras: ["objetivo"] },
  "regla-4-fire": { calculadoras: ["fire"] },
  "independencia-financiera-tasa-de-ahorro": { calculadoras: ["fire"] },
};

export function herramientasDe(slug: string): HerramientasArticulo {
  return Object.hasOwn(HERRAMIENTAS_POR_ARTICULO, slug) ? HERRAMIENTAS_POR_ARTICULO[slug] : {};
}

export function slugsDeCalculadora(clave: ClaveCalculadora): string[] {
  return Object.keys(HERRAMIENTAS_POR_ARTICULO).filter((s) =>
    HERRAMIENTAS_POR_ARTICULO[s].calculadoras?.includes(clave),
  );
}

export function slugsDePantalla(id: PantallaId): string[] {
  return Object.keys(HERRAMIENTAS_POR_ARTICULO).filter((s) => HERRAMIENTAS_POR_ARTICULO[s].pantalla === id);
}
