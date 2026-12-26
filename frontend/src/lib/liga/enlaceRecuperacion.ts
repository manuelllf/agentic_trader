// Enlace de recuperación del correo: el token viaja en el fragmento (`#`) de la dirección,
// que el navegador no manda al servidor ni en el Referer. Al leerlo se quita de la dirección
// en esta misma entrada del historial y solo vive en sessionStorage hasta que se usa, se
// agota para siempre o la persona cierra la sesión. Nunca va en `next` ni en una petición.

export const CLAVE_ENLACE_RECUPERACION = "vennett-enlace-recuperacion";

export type EnlaceRecuperacion = {
  token: string;
  accion: "cancelar" | "ejecutar" | "mal";
};

function accionValida(valor: string | null): EnlaceRecuperacion["accion"] {
  return valor === "cancelar" || valor === "ejecutar" ? valor : "mal";
}

export function guardarEnlaceRecuperacion(enlace: EnlaceRecuperacion): void {
  try {
    sessionStorage.setItem(CLAVE_ENLACE_RECUPERACION, JSON.stringify(enlace));
  } catch {
    // Sin almacenamiento disponible, la página sigue con lo leído en memoria.
  }
}

export function leerEnlaceRecuperacionGuardado(): EnlaceRecuperacion | null {
  try {
    const guardado = sessionStorage.getItem(CLAVE_ENLACE_RECUPERACION);
    if (!guardado) return null;
    const datos = JSON.parse(guardado) as { token?: string; accion?: string };
    if (!datos.token) return null;
    return { token: datos.token, accion: accionValida(datos.accion ?? null) };
  } catch {
    return null;
  }
}

export function borrarEnlaceRecuperacion(): void {
  try {
    sessionStorage.removeItem(CLAVE_ENLACE_RECUPERACION);
  } catch {
    // Sin almacenamiento no hay nada que borrar.
  }
}

/** Lee el enlace de la dirección (fragmento primero; la query, solo por compatibilidad con
 *  enlaces ya enviados), lo quita de la barra en esta misma entrada del historial y lo
 *  guarda para sobrevivir al paso por entrar. */
export function leerEnlaceRecuperacionDeLaDireccion(): EnlaceRecuperacion | null {
  if (typeof window === "undefined") return null;
  const delFragmento = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const params = delFragmento.get("token") ? delFragmento
    : new URLSearchParams(window.location.search);
  const token = params.get("token");
  if (!token) return null;
  window.history.replaceState(window.history.state, "", window.location.pathname);
  const enlace: EnlaceRecuperacion = { token, accion: accionValida(params.get("accion")) };
  guardarEnlaceRecuperacion(enlace);
  return enlace;
}
