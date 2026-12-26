/** Id de usuario conocido; undefined = aún sin saber (primera lectura en curso). */
export type IdUsuarioConocido = string | null | undefined;

/**
 * Toca limpiar código canjeado y caché solo cuando ya había un usuario y cambia o desaparece.
 * El primer inicio (sin sesión -> usuario) no limpia: en Google en Android el evento SIGNED_IN
 * llega en mitad del canje y la pantalla de vuelta comparte esa promesa. Un refresco del mismo
 * usuario tampoco limpia nada.
 */
export function debeLimpiarPorCambio(anterior: IdUsuarioConocido, siguiente: string | null): boolean {
  if (anterior === undefined || anterior === null) return false;
  return anterior !== siguiente;
}
