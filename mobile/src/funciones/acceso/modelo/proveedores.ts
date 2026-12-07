import { Platform } from "react-native";
// Proveedores para entrar con una cuenta externa, como en la web (frontend/src/lib/liga/proveedores.ts).
// Apple va con la hoja nativa en iPhone. Hace falta Apple activo en Supabase con el identificador de la app.
export const GOOGLE_ACTIVO = true;
export const APPLE_ACTIVO = Platform.OS === "ios";

/** Solo nombres de alias válidos: minúsculas, números, punto y guion bajo, de 3 a 20. */
export function esAliasValido(alias: string): boolean {
  return /^[a-z0-9_.]{3,20}$/.test(alias);
}
