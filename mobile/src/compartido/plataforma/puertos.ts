// Lo que la app necesita del dispositivo, sin saber cómo se hace. Los adaptadores viven en
// src/infra/ y se eligen al arrancar; así se pueden cambiar (o simular en pruebas) sin tocar pantallas.

/** Guardado local rápido y síncrono, para la caché y las preferencias. */
export interface Almacen {
  leer(clave: string): string | null;
  escribir(clave: string, valor: string): void;
  borrar(clave: string): void;
}

/** Guardado cifrado por el sistema (llavero), para lo que es secreto. */
export interface Llavero {
  leer(clave: string): Promise<string | null>;
  escribir(clave: string, valor: string): Promise<void>;
  borrar(clave: string): Promise<void>;
}

export interface Red {
  /** Estado actual; true si se supone que hay conexión. */
  enLinea(): Promise<boolean>;
  /** Avisa de cada cambio. Devuelve la función para dejar de escuchar. */
  suscribir(avisar: (enLinea: boolean) => void): () => void;
}

/** Sesión de la cuenta: lectura inicial y avisos de cambio. El adaptador habla con Supabase. */
export interface Sesiones {
  obtener(): Promise<import("@supabase/supabase-js").Session | null>;
  escuchar(avisar: (sesion: import("@supabase/supabase-js").Session | null) => void): () => void;
  /** Guarda la sesión que devuelve el servidor (tras entrar o registrarse). */
  instalar(tokens: { access_token: string; refresh_token: string }): Promise<void>;
  cerrar(): Promise<void>;
  /** Cambia la contraseña de la sesión actual (tras el enlace de recuperación). */
  cambiarClave(clave: string): Promise<void>;
}
