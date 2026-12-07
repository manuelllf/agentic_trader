import type { AvisoCartera } from "./tipos";

/** Qué clave de texto y qué valores lleva cada aviso de la cartera (la web los escribe igual). */
export function textoAviso(aviso: AvisoCartera, t: (clave: string, valores?: Record<string, string | number>) => string, porcentaje: (n: number) => string): string | null {
  switch (aviso.codigo) {
    case "caja":
      return t("builder_aviso_caja", { count: aviso.huecos ?? 0, percent: porcentaje(aviso.pct ?? 0) });
    case "concentracion":
      return t("builder_aviso_concentracion", { percent: porcentaje(aviso.pct ?? 0), sector: aviso.sector ?? "" });
    case "pocas":
      return t("builder_aviso_pocas", { count: aviso.n ?? 0 });
    default:
      return null;
  }
}
