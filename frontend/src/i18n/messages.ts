import type { AbstractIntlMessages } from "next-intl";
import type { Locale } from "./locale";

export const PUBLIC_DOMAINS = ["common", "landing", "auth", "league", "strategies", "builder",
  "app", "appBase", "appCuenta", "appFicha", "appMias", "appCrear", "appLiga",
  "privateLeagues", "account", "planes", "legal", "help", "blog", "criptico", "system", "meta", "learn", "editorial", "estrategias", "calculadoras", "activos"] as const;

export const ADMIN_DOMAINS = ["admin", "blogAdmin", "alpha", "alphaOperations", "beta", "omega",
  "panelLiga", "panelPersonas", "panelContenido", "panelSistema", "panelOmega", "panelDatos", "panelAgente"] as const;

export const DOMAINS = [...PUBLIC_DOMAINS, ...ADMIN_DOMAINS] as const;

export type MessageScope = "all" | "public";

export async function loadMessages(locale: Locale, scope: MessageScope = "all"): Promise<AbstractIntlMessages> {
  const domains = scope === "public" ? PUBLIC_DOMAINS : DOMAINS;
  const catalogs = await Promise.all(domains.map(async (domain) => {
    // Ruta relativa y no el nombre del paquete: la importación dinámica por carpeta no encaja con "exports".
    const catalogModule = await import(`../../../packages/textos/messages/${locale}/${domain}.json`);
    return catalogModule.default as Record<string, string>;
  }));
  const merged: Record<string, string> = {};
  for (const catalog of catalogs) {
    for (const [key, value] of Object.entries(catalog)) {
      if (key in merged) throw new Error(`Duplicate i18n key: ${key}`);
      merged[key] = value;
    }
  }
  return merged;
}
