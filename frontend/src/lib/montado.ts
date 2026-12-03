import { useSyncExternalStore } from "react";

const sinSuscripcion = () => () => {};

/**
 * `false` en el servidor y durante la hidratación; `true` ya en el navegador. Para pintar algo que
 * solo existe en el navegador sin que el marcado del servidor y el del cliente se desajusten.
 */
export function useMontado(): boolean {
  return useSyncExternalStore(sinSuscripcion, () => true, () => false);
}
