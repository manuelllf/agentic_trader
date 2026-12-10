/** Carga la página desde el servidor, sin la navegación interna de Next. Reemplaza la entrada actual: si no, atrás vuelve a la otra versión del idioma. */
export function cargarDocumento(url: string): void {
  window.location.replace(url);
}
