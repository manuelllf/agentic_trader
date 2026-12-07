import { useMutation, useQueryClient } from "@tanstack/react-query";
import { errorDeApi, useApi } from "@/compartido/api/Api";

/** Cambia el alias (el nombre que ve la liga). El servidor limita cuántas veces se cambia. */
export function useCambiarAlias() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (alias: string) => {
      const { data, error, response } = await api.PATCH("/liga/yo", { body: { alias } });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: () => cliente.invalidateQueries({ queryKey: ["liga", "yo"] }),
  });
}

/** Da de baja la cuenta. Hay que escribir la palabra de confirmación tal cual la pide la pantalla. */
export function useBorrarCuenta() {
  const api = useApi();
  return useMutation({
    mutationFn: async (confirmacion: string) => {
      const { response, error } = await api.DELETE("/liga/yo", { body: { confirmacion } });
      if (!response.ok) throw errorDeApi(response.status, error);
    },
  });
}

/** Pide «mis datos» en el formato de la web. Lo que llega se guarda en un archivo y se comparte. */
export function useExportarDatos() {
  const api = useApi();
  return useMutation({
    mutationFn: async () => {
      const resultado = await api.GET("/liga/yo/exportar");
      if (!resultado.data) throw errorDeApi(resultado.response.status, resultado.error);
      return resultado.data;
    },
  });
}
