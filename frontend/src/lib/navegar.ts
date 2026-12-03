/**
 * Navegación completa a una página de la web. Se usa después de cambiar la sesión (entrar, salir,
 * cambiar la clave): el servidor tiene que volver a leer las cookies, y el router de Next no lo hace.
 */
export function irAPagina(ruta: string): void {
  window.location.assign(ruta);
}
