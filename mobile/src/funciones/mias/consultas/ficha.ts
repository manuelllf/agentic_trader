import { useQuery, type QueryFunctionContext } from "@tanstack/react-query";
import { ErrorApi, useApi, type ClienteLiga } from "@/compartido/api/Api";
import type { FichaApi } from "../modelo/tipos";

/** Petición de la ficha: la señal de TanStack aborta la red cuando nadie la espera ya. */
export function peticionFicha(api: ClienteLiga, id: string) {
  return async ({ signal }: QueryFunctionContext): Promise<FichaApi> => {
    const { data, response } = await api.GET("/liga/fichas/{id}", {
      params: { path: { id } },
      signal,
    });
    if (!data) throw new ErrorApi(response.status);
    return data;
  };
}

/**
 * Ficha de una estrategia para alimentar Mías (serie, posiciones, receta).
 * Comparte clave de caché con la pantalla de Ficha y solo se activa en la página visible y vecinas.
 */
export function useFichaMia(id: string | null, activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "ficha", id],
    enabled: Boolean(id && activa),
    queryFn: peticionFicha(api, id ?? ""),
    staleTime: 60_000,
  });
}
