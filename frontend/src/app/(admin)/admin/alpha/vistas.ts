// Secciones de la sala y nombres antiguos de ?v=, que siguen valiendo.
// Fuera del componente de cliente: la página del servidor también la usa para leer la dirección.
export const SECCIONES = ["ahora", "diario", "tesis", "mente", "sistema"] as const;
export type SeccionAlpha = (typeof SECCIONES)[number];
/** Alias histórico: el tipo de vista de la raíz. */
export type Vista = SeccionAlpha;
export const VISTAS = SECCIONES;

export type SubDiario = "decisiones" | "dias" | "informes";

const LEGADO: Record<string, SeccionAlpha> = {
  hoy: "ahora",
  informes: "diario",
  agente: "mente",
  control: "sistema",
};

/** Sección pedida en la dirección: vale el nombre nuevo (?s=) y el antiguo (?v=). */
export const seccionDe = (v: string | undefined): SeccionAlpha => {
  if ((SECCIONES as readonly string[]).includes(v ?? "")) return v as SeccionAlpha;
  return LEGADO[v ?? ""] ?? "ahora";
};

export const vistaDe = seccionDe;

/** Subvista del Diario que pide la dirección antigua (?v=informes). */
export const subDiarioDe = (v: string | undefined): SubDiario => (v === "informes" ? "informes" : "decisiones");
