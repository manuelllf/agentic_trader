import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { components } from "@vennett/liga-contrato/liga";
import { ErrorApi, useApi } from "@/compartido/api/Api";

export type EmpresaBusqueda = components["schemas"]["EmpresaBusquedaOut"];

/** Busca empresas del universo por nombre o ticker. */
export function useBuscarUniverso(texto: string) {
  const api = useApi();
  const q = texto.trim();
  return useQuery({
    queryKey: ["liga", "universo", q],
    enabled: q.length > 0,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/universo/buscar", { params: { query: { q } } });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
    placeholderData: keepPreviousData,
    meta: { persistir: false },
  });
}
