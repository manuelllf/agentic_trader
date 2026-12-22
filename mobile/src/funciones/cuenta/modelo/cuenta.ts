/** Requisitos de la contraseña, igual que en la web: 8 caracteres, una mayúscula y un símbolo. */
export function requisitosClave(clave: string): { longitud: boolean; mayuscula: boolean; simbolo: boolean } {
  return {
    longitud: Array.from(clave).length >= 8,
    mayuscula: /\p{Lu}/u.test(clave),
    simbolo: /[^\p{L}\p{N}\s]/u.test(clave),
  };
}

export function claveValida(clave: string): boolean {
  const requisitos = requisitosClave(clave);
  return requisitos.longitud && Array.from(clave).length <= 200 && requisitos.mayuscula && requisitos.simbolo;
}

/** El correo sin revelarlo entero: primera letra, puntos y el dominio. */
export function correoOculto(email: string): string {
  const arroba = email.indexOf("@");
  return arroba < 0 ? "•••••" : `${email.slice(0, 1)}•••••${email.slice(arroba)}`;
}

/** Lo que el servidor deja escribir como alias: sin espacios al borde y en minúsculas. */
export function aliasLimpio(valor: string): string {
  return valor.trim().toLowerCase();
}

/** Clave del resumen de avisos de Cuenta, como la web: push de este dispositivo y correo. */
export function resumenAvisosCuenta(
  cargando: boolean,
  push: boolean,
  correo: boolean,
): string | null {
  if (cargando) return null;
  if (push && correo) return "app_cuenta_avisos_resumen";
  if (push) return "app_cuenta_avisos_solo_push";
  if (correo) return "account_avisos_resumen_correo";
  return "account_avisos_resumen_ninguno";
}

/** El bloqueo por permiso denegado solo se limpia cuando el permiso ya esta concedido. */
export function limpiaBloqueo(permiso: string, bloqueado: boolean): boolean {
  return permiso === "concedido" ? false : bloqueado;
}

/** Texto de un comentario listo para enviar, o null si está vacío o solo tiene espacios. */
export function comentarioListo(valor: string): string | null {
  const limpio = valor.trim();
  return limpio ? limpio : null;
}
