import { createTranslator } from "next-intl";
import type { Idioma, Textos, Traducir } from "@/lib/criptico/tipos";

export function traductor(idioma: Idioma, textos: Textos): Traducir {
  return createTranslator({ locale: idioma, messages: textos }) as Traducir;
}

export const ruta = (idioma: Idioma) => idioma === "es" ? "/criptico" : "/en/criptico";
export const rutaArchivo = (idioma: Idioma) => idioma === "es" ? "/criptico/archivo" : "/en/criptico/archive";
export const rutaToken = (idioma: Idioma, accion: "confirmar" | "baja") =>
  idioma === "es" ? `/criptico/${accion}` : `/en/criptico/${accion === "confirmar" ? "confirm" : "unsubscribe"}`;
