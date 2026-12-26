// Métodos TOTP de una cuenta (Supabase): nombre visible y fecha de alta para enseñarlos
// en el paso del código y en Cuenta. Lo que no tiene nombre se llama «Método N» y lo que
// no tiene fecha (factores de antes de esta pantalla) no muestra línea de fecha.
import type { Locale } from "@/i18n/locale";

export interface MetodoTotp {
  id: string;
  nombre: string | null;
  creado: string | null;
}

type Traducir = (key: string, values?: Record<string, number | string>) => string;

export function desdeFactor(factor: {
  id: string;
  friendly_name?: string | null;
  created_at?: string | null;
}): MetodoTotp {
  return {
    id: factor.id,
    nombre: factor.friendly_name?.trim() ? factor.friendly_name.trim() : null,
    creado: factor.created_at ?? null,
  };
}

export function etiquetaMetodo(metodo: MetodoTotp, indice: number, t: Traducir): string {
  return metodo.nombre ?? t("account_metodo_n", { n: indice + 1 });
}

function esHoy(iso: string): boolean {
  const fecha = new Date(iso);
  const hoy = new Date();
  return fecha.getFullYear() === hoy.getFullYear()
    && fecha.getMonth() === hoy.getMonth()
    && fecha.getDate() === hoy.getDate();
}

export function subMetodo(metodo: MetodoTotp, t: Traducir, locale: Locale): string {
  if (!metodo.creado) return "";
  if (esHoy(metodo.creado)) return t("account_metodo_hoy");
  const fecha = new Date(metodo.creado).toLocaleDateString(locale, {
    day: "numeric", month: "short", year: "numeric",
  });
  return t("account_metodo_anadido", { fecha });
}

/** La fecha corta de la fila de Cuenta: «Hoy» o «6 dic 2026», sin el «Añadido» del acceso. */
export function fechaMetodo(metodo: MetodoTotp, t: Traducir, locale: Locale): string {
  if (!metodo.creado) return "";
  if (esHoy(metodo.creado)) return t("account_metodo_hoycorta");
  return new Date(metodo.creado).toLocaleDateString(locale, {
    day: "numeric", month: "short", year: "numeric",
  });
}

/** «29 de diciembre» / «December 29»: la fecha de vuelta de una recuperación. */
export function fechaLarga(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "long" });
}
