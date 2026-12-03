import type { ReactNode } from "react";
import { useLocales } from "expo-localization";
import { IntlProvider } from "use-intl";
import esApp from "@vennett/textos/messages/es/app.json";
import esAuth from "@vennett/textos/messages/es/auth.json";
import esComun from "@vennett/textos/messages/es/common.json";
import esLiga from "@vennett/textos/messages/es/league.json";
import esSistema from "@vennett/textos/messages/es/system.json";
import enApp from "@vennett/textos/messages/en/app.json";
import enAuth from "@vennett/textos/messages/en/auth.json";
import enComun from "@vennett/textos/messages/en/common.json";
import enLiga from "@vennett/textos/messages/en/league.json";
import enSistema from "@vennett/textos/messages/en/system.json";

// Catálogos planos (claves con prefijo de dominio, como en la web). Se amplía por dominio al crecer.
const CATALOGOS = {
  es: { ...esApp, ...esAuth, ...esComun, ...esLiga, ...esSistema },
  en: { ...enApp, ...enAuth, ...enComun, ...enLiga, ...enSistema },
} as const;

export type Idioma = keyof typeof CATALOGOS;

/** Idioma del dispositivo; si no es español ni inglés, inglés. */
export function idiomaDelDispositivo(codigo: string | undefined): Idioma {
  return codigo?.toLowerCase().startsWith("es") ? "es" : "en";
}

export function ProveedorIdioma({ children }: { children: ReactNode }) {
  const [preferido] = useLocales();
  const idioma = idiomaDelDispositivo(preferido?.languageCode ?? undefined);
  // La zona horaria del dispositivo: las horas de la cuenta se muestran en ella.
  const zona = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <IntlProvider locale={idioma} messages={CATALOGOS[idioma]} timeZone={zona}>
      {children}
    </IntlProvider>
  );
}
