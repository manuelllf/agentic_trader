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
  /** Nivel de la sesión ahora y el que pide la cuenta (aal2 si tiene dos pasos y aún no ha pasado el código). */
  niveles(): Promise<{ actual: NivelSesion | null; siguiente: NivelSesion | null }>;
  /** Los factores de código de la cuenta (la app 2FA). */
  factoresTotp(): Promise<FactorTotp[]>;
  /** Empieza el alta de un factor con ese nombre visible: devuelve el QR y la clave a mano para la app de códigos. */
  inscribirTotp(nombre: string): Promise<InscripcionTotp>;
  /** Pide por correo la recuperación del segundo factor (sesión `aal1`). Nunca ejecuta: eso es solo web. */
  solicitarRecuperacion(idioma: "es" | "en"): Promise<ResultadoSolicitarRecuperacion>;
  /** Comprueba un código de 6 cifras contra un factor (alta o acceso). */
  verificarTotp(factorId: string, codigo: string): Promise<void>;
  desinscribirTotp(factorId: string): Promise<void>;
  /** Vuelve a leer la sesión para que el nivel nuevo cuente. */
  refrescar(): Promise<void>;
  /** Entra con correo y contraseña en la cuenta de Supabase. «sin_confirmar» si el correo aún no se ha confirmado. */
  entrarConCorreo(correo: string, clave: string): Promise<"ok" | "sin_confirmar" | "fallo">;
  /** Entra con Google en el navegador del sistema. Lanza si el usuario cancela o el proveedor falla. */
  entrarConGoogle(): Promise<void>;
  /** Entra con la cuenta de Apple (hoja nativa de iOS). Lanza si el usuario cancela o Apple falla. */
  entrarConApple(): Promise<void>;
  /** Manda al correo el enlace para entrar sin contraseña. La respuesta es la misma exista o no la cuenta. */
  enlaceAcceso(correo: string): Promise<void>;
  /** Cambia el código de un enlace que abrió la app por una sesión. */
  canjearCodigo(codigo: string): Promise<void>;
  /** Olvida el código ya canjeado (la sesión cambió de cuenta o desapareció sin pasar por cerrar). */
  olvidarCodigos(): void;
  /** Asistentes de IA con acceso concedido a la cuenta. Lanza si la lista no llega. */
  asistentesConectados(): Promise<AsistenteConectado[]>;
  /** Quita el acceso a un asistente. Lanza si Supabase no confirma la revocación. */
  desconectarAsistente(clientId: string): Promise<void>;
}

/** Un asistente de IA conectado a la cuenta (su nombre puede faltar si el cliente no lo trae). */
export interface AsistenteConectado {
  clientId: string;
  nombre: string | null;
  conectadoEn: string;
}

export type NivelSesion = "aal1" | "aal2";
export type FactorTotp = {
  id: string;
  verificado: boolean;
  /** Nombre visible en Supabase; `null` en factores de antes de poder nombrarlo. */
  nombre: string | null;
  /** Alta en Supabase (ISO); `null` si no viene. */
  creadaEn: string | null;
};

/** Respuesta de pedir la recuperación, con el caso a la vista para enseñar su pantalla. */
export type ResultadoSolicitarRecuperacion =
  | { estado: "ok"; listaEn?: string }
  | { estado: "pendiente"; listaEn: string }
  | { estado: "admin" }
  | { estado: "error"; mensaje: string };
export type InscripcionTotp = { id: string; qr: string; secreto: string };

export type PermisoAvisos = "concedido" | "denegado" | "pendiente";

/** Avisos del sistema: permiso, token para el servidor, canales de Android, la insignia y los toques. */
export interface Notificaciones {
  permiso(): Promise<PermisoAvisos>;
  pedirPermiso(): Promise<PermisoAvisos>;
  /** Token de envío de este dispositivo, o null si la compilación no tiene cómo recibir avisos. */
  tokenEnvio(): Promise<string | null>;
  /** Crea los canales de Android (no hace nada en iPhone). */
  crearCanales(nombres: Record<"cartera" | "resultados" | "incidencias", string>): Promise<void>;
  /** Número en el icono de la app. */
  ajustarInsignia(cuantas: number): Promise<void>;
  /** Avisa de la ruta del aviso tocado. Devuelve la función para dejar de escuchar. */
  alTocar(avisar: (ruta: string) => void): () => void;
}

/** Lo que leen los widgets del teléfono: la instantánea en JSON (null si no hay sesión). */
export interface Widgets {
  guardar(instantanea: string | null): void;
}
