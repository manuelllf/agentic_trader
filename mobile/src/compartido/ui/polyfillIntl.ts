// Polyfill de Intl.PluralRules para Hermes (iOS/Android) sin pisar el nativo si existe y funciona.
import "@formatjs/intl-getcanonicallocales/polyfill.js";
import "@formatjs/intl-locale/polyfill.js";
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/es.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import { PluralRules } from "@formatjs/intl-pluralrules";
import { shouldPolyfill } from "@formatjs/intl-pluralrules/should-polyfill.js";

type DatosLocale = Parameters<typeof PluralRules.__addLocaleData>[0];
type GlobalFormatJs = typeof globalThis & { __FORMATJS_PLURALRULES_DATA__?: DatosLocale[] };

/** Instala el polyfill de Intl.PluralRules si falta o no cubre es/en, sin pisar el nativo. */
export function asegurarIntlPluralRules(): void {
  if (!shouldPolyfill("es") && !shouldPolyfill("en")) return;
  Object.defineProperty(Intl, "PluralRules", {
    value: PluralRules,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  const global = globalThis as GlobalFormatJs;
  if (global.__FORMATJS_PLURALRULES_DATA__) {
    for (const datos of global.__FORMATJS_PLURALRULES_DATA__) {
      PluralRules.__addLocaleData(datos);
    }
    delete global.__FORMATJS_PLURALRULES_DATA__;
  }
}

asegurarIntlPluralRules();
