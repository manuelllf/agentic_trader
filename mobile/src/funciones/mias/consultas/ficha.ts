import { useQuery } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";
import type { FichaApi } from "../modelo/tipos";

/**
 * Ficha de una estrategia para alimentar Mías (serie, posiciones, receta).
 * Comparte clave de caché con la pantalla de Ficha y solo se activa en la página visible y vecinas.
 */
export function useFichaMia(id: string | null, activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "ficha", id],
    enabled: Boolean(id && activa),
    queryFn: async (): Promise<FichaApi> => {
      const { data, response } = await api.GET("/liga/fichas/{id}", {
        params: { path: { id: id! } },
      });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}
