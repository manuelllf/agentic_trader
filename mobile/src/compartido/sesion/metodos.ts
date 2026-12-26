// Nombre y fecha de un método de verificación para enseñarlo igual en acceso y en Cuenta.
// Sin nombre (factores de antes de poder nombrarlo) va como «Método N»; sin fecha, sin línea.
import type { FactorTotp } from "@/compartido/plataforma/puertos";

export type TraducirMetodo = (clave: string, valores?: Record<string, string | number>) => string;

export function etiquetaMetodo(metodo: FactorTotp, indice: number, t: TraducirMetodo): string {
  return metodo.nombre ?? t("account_metodo_n", { n: indice + 1 });
}

function esHoy(iso: string): boolean {
  const fecha = new Date(iso);
  const hoy = new Date();
  return fecha.getFullYear() === hoy.getFullYear()
    && fecha.getMonth() === hoy.getMonth()
    && fecha.getDate() === hoy.getDate();
}

export function subMetodo(metodo: FactorTotp, t: TraducirMetodo, idioma: "es" | "en"): string {
  if (!metodo.creadaEn) return "";
  if (esHoy(metodo.creadaEn)) return t("account_metodo_hoy");
  const fecha = new Date(metodo.creadaEn).toLocaleDateString(idioma, {
    day: "numeric", month: "short", year: "numeric",
  });
  return t("account_metodo_anadido", { fecha });
}

/** La fecha corta de la fila de Cuenta: «Hoy» o «6 dic 2026», sin el «Añadido» del acceso. */
export function fechaMetodo(metodo: FactorTotp, t: TraducirMetodo, idioma: "es" | "en"): string {
  if (!metodo.creadaEn) return "";
  if (esHoy(metodo.creadaEn)) return t("account_metodo_hoycorta");
  return new Date(metodo.creadaEn).toLocaleDateString(idioma, {
    day: "numeric", month: "short", year: "numeric",
  });
}

/** «29 de diciembre» / «December 29»: la fecha de vuelta de una recuperación. */
export function fechaLarga(iso: string, idioma: "es" | "en"): string {
  return new Date(iso).toLocaleDateString(idioma, { day: "numeric", month: "long" });
}
