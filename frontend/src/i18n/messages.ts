import type { AbstractIntlMessages } from "next-intl";
import type { Locale } from "./locale";

export const DOMAINS = ["common", "landing", "auth", "league", "strategies", "builder",
  "privateLeagues", "account", "planes", "legal", "help", "admin", "blogAdmin", "blog", "criptico", "alpha", "alphaOperations", "beta", "omega", "system", "meta", "learn",
  "panelLiga", "panelPersonas", "panelContenido", "panelSistema", "panelOmega", "panelDatos", "panelAgente", "editorial"] as const;

export async function loadMessages(locale: Locale): Promise<AbstractIntlMessages> {
  const catalogs = await Promise.all(DOMAINS.map(async (domain) => {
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
