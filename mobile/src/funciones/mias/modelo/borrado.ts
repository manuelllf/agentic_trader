/** Ocultas tras un refresco: las ya enviadas solo se destapan cuando el servidor ya no las devuelve. */
export function siguientesOcultas(
  ocultas: readonly string[],
  confirmadas: readonly string[],
  presentes: readonly string[],
): string[] {
  return ocultas.filter((clave) => !(confirmadas.includes(clave) && !presentes.includes(clave)));
}
