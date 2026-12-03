import { useCallback, useSyncExternalStore } from "react";

const sinSuscripcion = () => () => {};

/** La parte de búsqueda de la URL (`?next=...`). Vacía en el servidor y durante la hidratación. */
export function useBusquedaUrl(): string {
  return useSyncExternalStore(sinSuscripcion, () => window.location.search, () => "");
}

/** Si una consulta de medios se cumple en el navegador. `false` en el servidor y durante la hidratación. */
export function useMedia(consulta: string): boolean {
  const suscribir = useCallback((avisar: () => void) => {
    const medio = window.matchMedia(consulta);
    medio.addEventListener("change", avisar);
    return () => medio.removeEventListener("change", avisar);
  }, [consulta]);
  return useSyncExternalStore(suscribir, () => window.matchMedia(consulta).matches, () => false);
}
