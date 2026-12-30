// Origen de la API para el navegador: con el borde activado va por el mismo origen
// (/api/v, sin segunda conexión ni preflight); sin él, directo a la URL pública.
// El servidor usa siempre la directa: el rewrite solo existe hacia fuera.
export const API_URL_VIA_EDGE = process.env.NEXT_PUBLIC_API_URL_VIA_EDGE === "1";

export const API_URL_DIRECTA = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export const API_URL = API_URL_VIA_EDGE ? "" : API_URL_DIRECTA;
