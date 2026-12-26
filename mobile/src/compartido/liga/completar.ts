// Espejo de debeCompletarCuenta de la web: la cuenta pendiente se completa, salvo en las pantallas
// que deben seguir accesibles sin haber aceptado (completar, legal, borrar la cuenta y el acceso).
const EXENTAS = [
  "/completar",
  "/paginas/legal",
  "/cuenta/borrar",
  "/callback",
  "/acceso/callback",
  "/entrar",
  "/registrar",
  "/restablecer",
  "/enlace",
  "/dos-pasos",
  "/bienvenida",
  "/avisos-alta",
  "/actualizar",
  "/desarrollo",
];

/** Si la cuenta está pendiente y la ruta no es exenta, toca pasar por completar. La raíz no cuenta:
 *  el arranque decide el destino y la guarda actúa al llegar a él. */
export function debeCompletarCuenta(pendiente: boolean, ruta: string): boolean {
  if (!pendiente || ruta === "" || ruta === "/") return false;
  return !EXENTAS.some((prefijo) => ruta === prefijo || ruta.startsWith(`${prefijo}/`));
}

/** Sesión dentro que aún debe el segundo factor: a dos-pasos estés donde estés, salvo rutas exentas. */
export function debeIrADosPasos(
  actual: string | null,
  siguiente: string | null,
  ruta: string,
): boolean {
  if (actual === null || siguiente !== "aal2" || actual === "aal2" || ruta === "" || ruta === "/") return false;
  return !EXENTAS.some((prefijo) => ruta === prefijo || ruta.startsWith(`${prefijo}/`));
}
