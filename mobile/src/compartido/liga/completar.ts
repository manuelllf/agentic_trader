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

/** Ruta en la que no se manda a dos-pasos (el propio acceso y sus alrededores). */
export function rutaExentaDeDosPasos(ruta: string): boolean {
  return EXENTAS.some((prefijo) => ruta === prefijo || ruta.startsWith(`${prefijo}/`));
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


let destinoTrasElCodigo: string | null = null;

/** Guarda la pantalla a la que volver tras pasar el código (E4). Las exentas y la raíz
 * nunca se guardan y nunca borran lo ya guardado: sin bucle desde el propio acceso. */
export function guardarDestinoAal2(ruta: string): void {
  if (!ruta || ruta === "/" || rutaExentaDeDosPasos(ruta)) return;
  destinoTrasElCodigo = ruta;
}

/** El destino guardado, una sola vez; null si no había ninguno. */
export function destinoTrasAal2(): string | null {
  const destino = destinoTrasElCodigo;
  destinoTrasElCodigo = null;
  return destino;
}


/** La ruta con su consulta (`?a=1&b=2`), para volver a la misma pantalla tras el código
 * sin perder lo que la propia pantalla lee de la dirección. Sin parámetros útiles, la ruta. */
export function conQuery(
  ruta: string,
  parametros: Record<string, string | string[] | undefined>,
): string {
  const consulta = new URLSearchParams();
  for (const [clave, valor] of Object.entries(parametros)) {
    if (valor === undefined) continue;
    if (Array.isArray(valor)) {
      for (const item of valor) consulta.append(clave, item);
    } else {
      consulta.append(clave, valor);
    }
  }
  const texto = consulta.toString();
  return texto ? `${ruta}?${texto}` : ruta;
}
