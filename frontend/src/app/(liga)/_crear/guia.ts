// Guía de primera vez en Crear: estado puro y su lectura/escritura en el navegador.
export const CLAVE_GUIA_CREAR = "vennett-guia-crear-v2";

export const PASOS_GUIA = ["paso_ejemplo", "paso_regla", "paso_elige", "paso_cartera", "paso_firmar"] as const;

export type PasoGuia = (typeof PASOS_GUIA)[number];

export type EstadoGuia = { hechos: PasoGuia[]; omitida: boolean };

const GUIA_VACIA = (): EstadoGuia => ({ hechos: [], omitida: false });

export function estadoInicialGuia(crudo: string | null): EstadoGuia {
  if (!crudo) return GUIA_VACIA();
  try {
    const datos = JSON.parse(crudo) as unknown;
    if (!datos || typeof datos !== "object") return GUIA_VACIA();
    const { hechos, omitida } = datos as { hechos?: unknown; omitida?: unknown };
    const lista = Array.isArray(hechos) ? PASOS_GUIA.filter((paso) => hechos.includes(paso)) : [];
    return { hechos: lista, omitida: omitida === true };
  } catch {
    return GUIA_VACIA();
  }
}

export function textoGuia(estado: EstadoGuia): string {
  return JSON.stringify({ hechos: estado.hechos, omitida: estado.omitida });
}

export function guiaVisible(estado: EstadoGuia, paso: PasoGuia, activa: boolean): boolean {
  return activa && !estado.omitida && !estado.hechos.includes(paso);
}

export function marcarPaso(estado: EstadoGuia, paso: PasoGuia): EstadoGuia {
  if (estado.hechos.includes(paso)) return estado;
  return {
    ...estado,
    hechos: PASOS_GUIA.filter((p) => p === paso || estado.hechos.includes(p)),
  };
}

export function omitirGuia(estado: EstadoGuia): EstadoGuia {
  return estado.omitida ? estado : { ...estado, omitida: true };
}

export function finalizarGuia(estado: EstadoGuia): EstadoGuia {
  return { ...marcarPaso(estado, "paso_firmar"), omitida: true };
}

export function leerGuia(): EstadoGuia {
  try {
    return estadoInicialGuia(localStorage.getItem(CLAVE_GUIA_CREAR));
  } catch {
    return GUIA_VACIA();
  }
}

export function guardarGuia(estado: EstadoGuia): void {
  try {
    localStorage.setItem(CLAVE_GUIA_CREAR, textoGuia(estado));
  } catch {
    // La guía puede seguir sin almacenamiento.
  }
}
