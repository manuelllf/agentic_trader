import { porcentaje } from "@vennett/liga-dominio";
import type { AvisoApp } from "../consultas/avisos";

export type TextoAviso = { titulo: string; texto: string; ir: "cartera" | "clasificacion" | null };
type T = (clave: string, valores?: Record<string, string | number>) => string;

/** Título y texto de cada tipo de aviso, con las mismas reglas que la web (textoAviso.ts). */
export function textoAviso(aviso: AvisoApp, t: T, locale: "es" | "en", zona?: string): TextoAviso | null {
  const hora = (iso: string) => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zona }).format(new Date(iso));
  const fecha = (iso: string) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: zona }).format(new Date(iso));
  const mes = (iso: string) => new Intl.DateTimeFormat(locale, { month: "long", timeZone: zona }).format(new Date(iso));
  const cifra = (v: unknown) => v == null || v === "" ? null : porcentaje(Number(v), 1, locale);
  const texto = (v: unknown) => typeof v === "string" ? v : "";
  const datos = aviso.datos;
  const cierra = texto(datos.cierra) || texto(aviso.caduca);
  const nombre = texto(datos.nombre) || texto(datos.estrategia);
  const numero = typeof datos.numero === "number" ? datos.numero : texto(datos.numero);
  const puesto = typeof datos.puesto_general === "number" ? datos.puesto_general : "-";
  const rent = cifra(datos.rentabilidad);
  const lista = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  const nombradas = (l: string[]) => l.length === 0 ? "-" : l.length <= 3 ? l.join(", ") : `${l.slice(0, 3).join(", ")} ${locale === "es" ? "y" : "and"} ${l.length - 3} ${locale === "es" ? "más" : "more"}`;
  const sp = cifra(datos.sp);
  switch (aviso.tipo) {
    case "cartera_lista":
      if (cierra && (lista(datos.entran).length || lista(datos.salen).length)) {
        return { titulo: t("aviso_cartera_lista_cambios_t"), texto: t("aviso_cartera_lista_cambios_d", { entran: nombradas(lista(datos.entran)), salen: nombradas(lista(datos.salen)), fecha: fecha(cierra), hora: hora(cierra) }), ir: "cartera" };
      }
      return cierra ? { titulo: t("aviso_cartera_lista_t", { mes: mes(cierra) }), texto: t("aviso_cartera_lista_d", { fecha: fecha(cierra), hora: hora(cierra) }), ir: "cartera" } : null;
    case "cambios_cierran":
      return cierra ? { titulo: t("aviso_cambios_cierran_t", { hora: hora(cierra) }), texto: t("aviso_cambios_cierran_d", { hora: hora(cierra) }), ir: "cartera" } : null;
    case "empieza":
      return { titulo: t("aviso_empieza_t"), texto: t("aviso_empieza_d"), ir: "cartera" };
    case "quitadas_vaciadas":
      return { titulo: t("aviso_quitadas_vaciadas_t"), texto: t("aviso_quitadas_vaciadas_d", { nombre }), ir: "cartera" };
    case "sin_pregunta":
      return { titulo: t("aviso_sin_pregunta_t"), texto: t("aviso_sin_pregunta_d", { nombre }), ir: "cartera" };
    case "primer_resultado":
      return { titulo: t("aviso_primer_resultado_t"), texto: rent && sp ? t("aviso_primer_resultado_d", { nombre, rent, sp }) : t("aviso_resumen_sin_datos"), ir: "cartera" };
    case "bajo_sp":
      return { titulo: t("aviso_bajo_sp_t", { numero }), texto: rent && sp ? t("aviso_bajo_sp_d", { rent, sp }) : t("aviso_resumen_sin_datos"), ir: "cartera" };
    case "informe_tres_meses":
      return { titulo: t("aviso_informe_tres_meses_t", { nombre }), texto: t("aviso_informe_tres_meses_d"), ir: "cartera" };
    case "resumen_semanal":
      return { titulo: t("aviso_resumen_semanal_t", { numero }), texto: rent && sp ? t("aviso_resumen_semanal_d", { rent, sp, puesto }) : t("aviso_resumen_sin_datos"), ir: "cartera" };
    case "resumen_cierre":
      return { titulo: t(datos.total == null ? "aviso_resumen_cierre_t_sin_total" : "aviso_resumen_cierre_t", { numero, puesto, total: Number(datos.total) }), texto: rent && sp ? t("aviso_resumen_cierre_d", { rent, sp }) : t("aviso_resumen_sin_datos"), ir: "clasificacion" };
    default:
      return null;
  }
}

/** Hora o día relativo, como la lista de la web: hoy, esta semana o fecha corta. */
export function cuando(iso: string, ahora: Date, locale: "es" | "en", zona?: string): string {
  const fecha = new Date(iso);
  const dia = (d: Date) => {
    const partes = new Intl.DateTimeFormat(locale, { year: "numeric", month: "numeric", day: "numeric", timeZone: zona }).formatToParts(d);
    const valor = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value);
    return Date.UTC(valor("year"), valor("month") - 1, valor("day"));
  };
  const dias = (dia(ahora) - dia(fecha)) / 86_400_000;
  const opciones: Intl.DateTimeFormatOptions = dias === 0
    ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
    : dias > 0 && dias <= 6 ? { weekday: "short" } : { day: "numeric", month: "short" };
  return new Intl.DateTimeFormat(locale, { ...opciones, timeZone: zona }).format(fecha).replace(/\.$/, "");
}
