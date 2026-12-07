import type { Notificaciones } from "../plataforma/puertos";

// El adaptador de avisos se elige al arrancar (ver app/_layout.tsx); las pantallas lo piden aquí.
let actual: Notificaciones | null = null;

export function instalarNotificaciones(puerto: Notificaciones) {
  actual = puerto;
}

export function notificaciones(): Notificaciones {
  if (!actual) throw new Error("Notificaciones sin instalar");
  return actual;
}
