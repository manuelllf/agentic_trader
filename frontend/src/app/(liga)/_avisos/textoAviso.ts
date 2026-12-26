import type { Aviso } from "@/lib/liga/api";
import { porcentaje } from "@vennett/liga-dominio";
import type { Locale } from "@/i18n/locale";

export type Destino = { ir: "cartera" | "clasificacion" | "resumen"; href: string | null };
export type TextoAviso = { titulo: string; texto: string; destino: Destino };
type T = (clave: string, valores?: Record<string, string | number>) => string;

export function textoAviso(aviso: Aviso, t: T, locale: Locale, zona?: string): TextoAviso | null {
  const hora = (iso: string) => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zona }).format(new Date(iso));
  const fecha = (iso: string) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: zona }).format(new Date(iso));
  const mes = (iso: string) => new Intl.DateTimeFormat(locale, { month: "long", timeZone: zona }).format(new Date(iso));
  const cifra = (v: unknown) => v == null || v === "" ? null : porcentaje(Number(v), 1, locale);
  const texto = (v: unknown) => typeof v === "string" ? v : "";
  const cierra = texto(aviso.datos.cierra) || texto(aviso.caduca);
  const nombre = texto(aviso.datos.nombre) || texto(aviso.datos.estrategia);
  const numero = typeof aviso.datos.numero === "number" ? aviso.datos.numero : texto(aviso.datos.numero);
  const puesto = typeof aviso.datos.puesto_general === "number" ? aviso.datos.puesto_general : "-";
  const rent = cifra(aviso.datos.rentabilidad);
  const sp = cifra(aviso.datos.sp);
  // El servidor manda el id de la estrategia en los avisos nuevos y el nombre en los
  // viejos: manda el id; sin ninguno no hay sitio exacto y se cae a la página general.
  const idEstrategia = texto(aviso.datos.estrategia_id);
  const paginaDe = idEstrategia
    ? `/mias?estrategia=${encodeURIComponent(idEstrategia)}`
    : nombre ? `/mias?estrategia=${encodeURIComponent(nombre)}` : "/mias";
  const cartera: Destino = { ir: "cartera", href: paginaDe };
  const lista = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  const nombradas = (l: string[]) => l.length === 0 ? "-" : l.length <= 3 ? l.join(", ") : `${l.slice(0, 3).join(", ")} ${locale === "es" ? "y" : "and"} ${l.length - 3} ${locale === "es" ? "más" : "more"}`;
  switch (aviso.tipo) {
    case "cartera_lista":
      if (cierra && (lista(aviso.datos.entran).length || lista(aviso.datos.salen).length)) {
        return { titulo: t("aviso_cartera_lista_cambios_t"), texto: t("aviso_cartera_lista_cambios_d", { entran: nombradas(lista(aviso.datos.entran)), salen: nombradas(lista(aviso.datos.salen)), fecha: fecha(cierra), hora: hora(cierra) }), destino: cartera };
      }
      return cierra ? { titulo: t("aviso_cartera_lista_t", { mes: mes(cierra) }), texto: t("aviso_cartera_lista_d", { fecha: fecha(cierra), hora: hora(cierra) }), destino: cartera } : null;
    case "cambios_cierran":
      return cierra ? { titulo: t("aviso_cambios_cierran_t", { hora: hora(cierra) }), texto: t("aviso_cambios_cierran_d", { hora: hora(cierra) }), destino: cartera } : null;
    case "empieza":
      return { titulo: t("aviso_empieza_t"), texto: t("aviso_empieza_d"), destino: cartera };
    case "quitadas_vaciadas":
      return { titulo: t("aviso_quitadas_vaciadas_t"), texto: t("aviso_quitadas_vaciadas_d", { nombre }), destino: cartera };
    case "sin_pregunta":
      return { titulo: t("aviso_sin_pregunta_t"), texto: t("aviso_sin_pregunta_d", { nombre }), destino: cartera };
    case "primer_resultado":
      return { titulo: t("aviso_primer_resultado_t"), texto: rent && sp ? t("aviso_primer_resultado_d", { nombre, rent, sp }) : t("aviso_resumen_sin_datos"), destino: cartera };
    case "bajo_sp":
      return { titulo: t("aviso_bajo_sp_t", { numero }), texto: rent && sp ? t("aviso_bajo_sp_d", { rent, sp }) : t("aviso_resumen_sin_datos"), destino: cartera };
    case "informe_tres_meses":
      return { titulo: t("aviso_informe_tres_meses_t", { nombre }), texto: t("aviso_informe_tres_meses_d"), destino: cartera };
    case "resumen_semanal":
      return { titulo: t("aviso_resumen_semanal_t", { numero }), texto: rent && sp ? t("aviso_resumen_semanal_d", { rent, sp, puesto }) : t("aviso_resumen_sin_datos"), destino: { ir: "resumen", href: paginaDe } };
    case "resumen_cierre":
      return { titulo: t(aviso.datos.total == null ? "aviso_resumen_cierre_t_sin_total" : "aviso_resumen_cierre_t", { numero, puesto, total: Number(aviso.datos.total) }), texto: rent && sp ? t("aviso_resumen_cierre_d", { rent, sp }) : t("aviso_resumen_sin_datos"), destino: { ir: "clasificacion", href: "/liga?vista=tabla" } };
    default: return null;
  }
}

export function cuando(iso: string, ahora: Date, locale: Locale, zona?: string): string {
  const fecha = new Date(iso);
  const dia = (d: Date) => {
    const partes = new Intl.DateTimeFormat(locale, { year: "numeric", month: "numeric", day: "numeric", timeZone: zona }).formatToParts(d);
    const valor = (tipo: string) => Number(partes.find(p => p.type === tipo)?.value);
    return Date.UTC(valor("year"), valor("month") - 1, valor("day"));
  };
  const dias = (dia(ahora) - dia(fecha)) / 86_400_000;
  const opciones: Intl.DateTimeFormatOptions = dias === 0
    ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
    : dias > 0 && dias <= 6 ? { weekday: "short" } : { day: "numeric", month: "short" };
  return new Intl.DateTimeFormat(locale, { ...opciones, timeZone: zona }).format(fecha).replace(/\.$/, "");
}
