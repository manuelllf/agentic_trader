const TRES_DIAS_MS = 3 * 24 * 60 * 60 * 1000;

/** El correo del alta arranca activado solo en cuentas recién creadas; quien ya lo tenía apagado o
 *  es antiguo ve lo que eligió. Misma regla que la web (`lib/liga/avisos.ts`). */
export function correoInicial(avisosCorreo: boolean | undefined, creadaEn: string | undefined, ahora = Date.now()): boolean {
  if (avisosCorreo) return true;
  const creada = creadaEn ? Date.parse(creadaEn) : NaN;
  return Number.isFinite(creada) && ahora - creada < TRES_DIAS_MS;
}
