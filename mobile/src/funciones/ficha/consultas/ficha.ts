import { useQuery } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";

/** Ficha pública de una estrategia. */
export function useFicha(id: string) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "ficha", id],
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/fichas/{id}", { params: { path: { id } } });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}

/** Notas de una empresa dentro de la estrategia (hoja de empresa). */
export function useEmpresa(id: string, ticker: string) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "empresa", id, ticker],
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/fichas/{id}/empresas/{ticker}", {
        params: { path: { id, ticker } },
      });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}
