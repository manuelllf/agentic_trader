import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";

export type AvisoApp = {
  id: number;
  tipo: string;
  creado: string;
  caduca: string;
  leido: boolean;
  datos: Record<string, unknown>;
};

/** La lista de avisos vigentes (pantalla 38). Requiere sesión. */
export function useListaAvisos(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "avisos", "lista"],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/avisos/lista");
      if (!data) throw new ErrorApi(response.status);
      return { sin_leer: data.sin_leer, avisos: data.avisos as AvisoApp[] };
    },
    staleTime: 60_000,
  });
}

/** Abrir un aviso lo marca como leído (la lista sola no marca nada), como en la web. */
export function useMarcarLeidos() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, response } = await api.POST("/liga/avisos/leidos");
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    onSuccess: (data) => {
      cliente.setQueryData(["liga", "avisos", "lista"], { sin_leer: data.sin_leer, avisos: data.avisos as AvisoApp[] });
      cliente.setQueryData(["liga", "avisos", "sin-leer"], data.sin_leer);
    },
  });
}
