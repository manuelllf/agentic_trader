import { createTranslator } from "next-intl";
import type { Locale } from "@/i18n/locale";
import { loadMessages } from "@/i18n/messages";

export type ValoresTexto = Record<string, string | number>;
export type EtiquetasTexto = Record<string, (chunks: string) => string>;

export interface TraductorMd {
  t: (clave: string, valores?: ValoresTexto) => string;
  markup: (clave: string, valores?: Record<string, string | number | ((chunks: string) => string)>) => string;
}

export async function traductorMarkdown(idioma: Locale): Promise<TraductorMd> {
  const messages = await loadMessages(idioma, "public");
  const raw = createTranslator({ locale: idioma, messages });
  return {
    t: (clave, valores) => raw(clave as never, valores as never),
    markup: (clave, valores) => raw.markup(clave as never, valores as never),
  };
}
