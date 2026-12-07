import { createContext, useContext, type ReactNode } from "react";
import { useLocales } from "expo-localization";
import { IntlProvider } from "use-intl";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import esApp from "@vennett/textos/messages/es/app.json";
import esAccount from "@vennett/textos/messages/es/account.json";
import esEditorial from "@vennett/textos/messages/es/editorial.json";
import esHelp from "@vennett/textos/messages/es/help.json";
import esLearn from "@vennett/textos/messages/es/learn.json";
import esLegal from "@vennett/textos/messages/es/legal.json";
import esBuilder from "@vennett/textos/messages/es/builder.json";
import esAuth from "@vennett/textos/messages/es/auth.json";
import esComun from "@vennett/textos/messages/es/common.json";
import esLiga from "@vennett/textos/messages/es/league.json";
import esSistema from "@vennett/textos/messages/es/system.json";
import esEstrategias from "@vennett/textos/messages/es/strategies.json";
import enApp from "@vennett/textos/messages/en/app.json";
import enAccount from "@vennett/textos/messages/en/account.json";
import enEditorial from "@vennett/textos/messages/en/editorial.json";
import enHelp from "@vennett/textos/messages/en/help.json";
import enLearn from "@vennett/textos/messages/en/learn.json";
import enLegal from "@vennett/textos/messages/en/legal.json";
import enBuilder from "@vennett/textos/messages/en/builder.json";
import enAuth from "@vennett/textos/messages/en/auth.json";
import enComun from "@vennett/textos/messages/en/common.json";
import enLiga from "@vennett/textos/messages/en/league.json";
import enSistema from "@vennett/textos/messages/en/system.json";
import enEstrategias from "@vennett/textos/messages/en/strategies.json";

// Catálogos planos (claves con prefijo de dominio, como en la web). Se amplía por dominio al crecer.
const CATALOGOS = {
  es: { ...esApp, ...esAccount, ...esAuth, ...esBuilder, ...esComun, ...esEditorial, ...esEstrategias, ...esHelp, ...esLearn, ...esLegal, ...esLiga, ...esSistema },
  en: { ...enApp, ...enAccount, ...enAuth, ...enBuilder, ...enComun, ...enEditorial, ...enEstrategias, ...enHelp, ...enLearn, ...enLegal, ...enLiga, ...enSistema },
} as const;

export type Idioma = keyof typeof CATALOGOS;
export type PreferenciaIdioma = "auto" | Idioma;
const OPCIONES_IDIOMA: readonly PreferenciaIdioma[] = ["auto", "es", "en"];

type ContextoIdioma = {
  idioma: Idioma;
  preferencia: PreferenciaIdioma;
  elegir: (valor: PreferenciaIdioma) => void;
};

const IdiomaContexto = createContext<ContextoIdioma>({
  idioma: "es",
  preferencia: "auto",
  elegir: () => {},
});

/** Idioma del dispositivo; si no es español ni inglés, inglés. */
export function idiomaDelDispositivo(codigo: string | undefined): Idioma {
  return codigo?.toLowerCase().startsWith("es") ? "es" : "en";
}

export function useIdiomaApp() {
  return useContext(IdiomaContexto);
}

export function ProveedorIdioma({ children }: { children: ReactNode }) {
  const [preferido] = useLocales();
  const [preferencia, elegir] = usePreferencia<PreferenciaIdioma>("idioma", "auto", OPCIONES_IDIOMA);
  const idioma = preferencia === "auto" ? idiomaDelDispositivo(preferido?.languageCode ?? undefined) : preferencia;
  // La zona horaria del dispositivo: las horas de la cuenta se muestran en ella.
  const zona = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <IdiomaContexto.Provider value={{ idioma, preferencia, elegir }}>
      <IntlProvider locale={idioma} messages={CATALOGOS[idioma]} timeZone={zona}>
        {children}
      </IntlProvider>
    </IdiomaContexto.Provider>
  );
}
