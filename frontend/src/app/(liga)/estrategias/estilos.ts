import type { Locale } from "@/i18n/locale";
import { cifra } from "../_crear/reglaTexto";
import catalogo from "./estilos.json";

// Los estilos del constructor. El JSON es la copia de `_estilos_catalogo()` del backend; una prueba vigila que no se separen.

export type ReglaEstilo = { clave: string; params: Record<string, number | string[]> };

export type Estilo = {
  clave: string;
  reglas: ReglaEstilo[];
  pesos: Record<string, number>;
  n_empresas: number;
  reparto: string;
  max_por_sector: number;
};

export const ESTILOS: readonly Estilo[] = catalogo as unknown as Estilo[];

/** Pesos que se muestran, en el orden de la liga. «Pregunta» es 0 en todos los estilos. */
export const CLAVES_PESO = ["negocio", "precio", "deuda", "pronto"] as const;
export const PESO_MAXIMO = 50;

const PREFIJO_SLUG = "estrategia-";

export const slugDeEstilo = (clave: string) => `${PREFIJO_SLUG}${clave}`;

export function estiloPorSlug(slug: string): Estilo | undefined {
  return ESTILOS.find((e) => slugDeEstilo(e.clave) === slug);
}

type Traducir = (clave: string, valores?: Record<string, string | number>) => string;

// Mismo formato que la hoja de Crear (`valorRegla`): «mín. 15 %», «máx. 25», «300 a 2.000 M$» o «Sí».
const PORCENTAJE = " %";
const MILLONES = " M$";

export function valorRegla(regla: ReglaEstilo, t: Traducir, locale: Locale): string {
  const n = (x: number) => cifra(x, locale);
  const p = regla.params as Record<string, number>;
  const minimo = (valor: string) => t("builder_regla_minimo", { valor });
  const maximo = (valor: string) => t("builder_regla_maximo", { valor });
  switch (regla.clave) {
    case "rentables": return minimo(`${n(p.roe_pct)}${PORCENTAJE}`);
    case "margen": return minimo(`${n(p.margen_pct)}${PORCENTAJE}`);
    case "crecen": return minimo(`${n(p.crecimiento_pct)}${PORCENTAJE}`);
    case "dividendo": return minimo(`${n(p.dividendo_pct)}${PORCENTAJE}`);
    case "fcf": return minimo(`${n(p.p)}${PORCENTAJE}`);
    case "castigadas_pct": return minimo(`${n(p.p)}${PORCENTAJE}`);
    case "payout": return maximo(`${n(p.p)}${PORCENTAJE}`);
    case "barata": return maximo(n(p.per));
    case "liquidez_corriente": return minimo(n(p.p));
    case "beta": return maximo(n(p.p));
    case "deuda": return maximo(n(p.anios));
    case "caja_neta":
    case "solo_sectores": return t("builder_yes");
    case "tamano":
      // Sin techo, como en la app: «mín.»; con techo, rango.
      if (p.hasta >= 5_000_000) return minimo(locale === "en" ? `$${n(p.desde)}M` : `${n(p.desde)}${MILLONES}`);
      return t("builder_regla_rango", { desde: n(p.desde), hasta: n(p.hasta) });
    default: return "";
  }
}
