import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorApi, errorDeApi, useApi, type ClienteLiga } from "@/compartido/api/Api";

/** Las ligas privadas de la cuenta. Requiere sesión; sin ella el servidor responde 401. */
export function useMisLigas(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "ligas"],
    enabled: activa,
    queryFn: async ({ signal }) => {
      const { data, response } = await api.GET("/liga/ligas", { signal });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}

/** Una liga con sus miembros, jornadas cerradas y la jornada en curso. */
export function useLiga(id: string, activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "ligas", id],
    enabled: activa && Boolean(id),
    queryFn: async ({ signal }) => {
      const { data, response } = await api.GET("/liga/ligas/{id}", { params: { path: { id } }, signal });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 120_000,
  });
}

/** Carga en paralelo el detalle de varias ligas compartiendo la misma caché que `useLiga`. */
export function useDetallesLigas(ids: readonly string[], activa: boolean) {
  const api = useApi();
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: ["liga", "ligas", id],
      enabled: activa && Boolean(id),
      queryFn: async ({ signal }) => {
        const { data, response } = await api.GET("/liga/ligas/{id}", { params: { path: { id } }, signal });
        if (!data) throw new ErrorApi(response.status);
        return data;
      },
      staleTime: 120_000,
    })),
  });
}

/** Cambia una liga y refresca Privadas (la lista y el detalle de esa liga). */
function useMutacionLiga<T, R = void>(
  ejecutar: (api: ClienteLiga, arg: T) => Promise<{ data?: R; error?: unknown; response: Response }>,
) {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (arg: T) => {
      const { data, error, response } = await ejecutar(api, arg);
      if (!response.ok) throw errorDeApi(response.status, error);
      return data as R;
    },
    // Invalidar la clave de la lista también refresca cada detalle (la clave del detalle empieza igual).
    onSuccess: () => cliente.invalidateQueries({ queryKey: ["liga", "ligas"] }),
  });
}

// El cupo por defecto del servidor; la app no pide otro.
const CUPO_POR_DEFECTO = 250;

/** Crea una liga como dueño con la estrategia elegida. Devuelve la liga creada (con su id). */
export function useCrearLiga() {
  return useMutacionLiga((api, { nombre, estrategia_id }: { nombre: string; estrategia_id: string }) =>
    api.POST("/liga/ligas", { body: { nombre, cupo: CUPO_POR_DEFECTO, estrategia_id } }));
}

/** Entra en una liga con su código de invitación y la estrategia elegida. */
export function useUnirseLiga() {
  return useMutacionLiga((api, { codigo, estrategia_id }: { codigo: string; estrategia_id: string }) =>
    api.POST("/liga/ligas/unirse", { body: { codigo, estrategia_id } }));
}

/** Cambia el código de invitación; el anterior deja de valer. */
export function useRotarCodigo() {
  return useMutacionLiga((api, id: string) => api.POST("/liga/ligas/{id}/codigo", { params: { path: { id } } }));
}

/** Expulsa a un miembro (solo quien organiza). */
export function useExpulsar() {
  return useMutacionLiga((api, { id, alias }: { id: string; alias: string }) =>
    api.DELETE("/liga/ligas/{id}/miembros/{alias}", { params: { path: { id, alias } } }));
}

/** Sale de una liga (quien no la organiza). */
export function useSalirLiga() {
  return useMutacionLiga((api, id: string) => api.DELETE("/liga/ligas/{id}/yo", { params: { path: { id } } }));
}
