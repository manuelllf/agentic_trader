/** Fecha de la última revisión de la política editorial (la misma que la web). */
export const FECHA_EDITORIAL_PUBLICA = "2026-11-17";

/** Las secciones de Quiénes somos y de la política editorial que van después de «qué publicamos». */
export const BLOQUES_QUIENES: { titulo: string; textos: string[] }[] = [
  { titulo: "editorial_como_titulo", textos: ["editorial_como_ia", "editorial_como_textos", "editorial_como_criptico", "editorial_como_firma"] },
  { titulo: "editorial_datos_titulo", textos: ["editorial_datos_precios", "editorial_datos_dividendos", "editorial_datos_simulado"] },
  { titulo: "editorial_independencia_titulo", textos: ["editorial_independencia_cobro", "editorial_independencia_brokers", "editorial_independencia_publicidad"] },
  { titulo: "editorial_no_titulo", textos: ["editorial_no"] },
  { titulo: "editorial_errores_titulo", textos: ["editorial_errores", "editorial_errores_nota"] },
];
