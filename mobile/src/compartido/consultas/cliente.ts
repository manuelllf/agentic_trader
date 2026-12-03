import { QueryClient } from "@tanstack/react-query";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import type { Almacen } from "@/compartido/plataforma/puertos";

// La caché se guarda 24 horas. Si cambia la versión de la app, se descarta entera.
export const CADUCIDAD_CACHE_MS = 24 * 60 * 60 * 1000;

export function crearClienteConsultas(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: CADUCIDAD_CACHE_MS,
        staleTime: 60_000,
        retry: (fallos, error) => fallos < 2 && !(error instanceof NoAutorizado),
      },
    },
  });
}

/** Un 401 o 403 no se reintenta: la sesión hay que renovarla, no insistir. */
export class NoAutorizado extends Error {}

export function crearPersistidor(almacen: Almacen, versionApp: string) {
  const clave = `consultas.${versionApp}`;
  return createSyncStoragePersister({
    storage: {
      getItem: (k) => almacen.leer(k),
      setItem: (k, v) => almacen.escribir(k, v),
      removeItem: (k) => almacen.borrar(k),
    },
    key: clave,
    throttleTime: 1000,
  });
}
