// Espejo de debeCompletarCuenta de la web: la cuenta pendiente se completa, salvo en las pantallas
// que deben seguir accesibles sin haber aceptado (completar, legal, borrar la cuenta y el acceso).
const EXENTAS = [
  "/completar",
  "/paginas/legal",
  "/cuenta/borrar",
  "/callback",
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
