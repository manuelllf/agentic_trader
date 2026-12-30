import { useQuery } from "@tanstack/react-query";
import { useLocale } from "use-intl";
import { ErrorApi, useApi } from "@/compartido/api/Api";
import type { CatalogoFicha } from "../modelo/tipos";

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

/** Catálogo de reglas para formatear la metodología de una ficha. Comparte caché con Crear. */
export function useCatalogoFicha(activo = true) {
  const api = useApi();
  const idioma = useLocale() === "en" ? "en" : "es";
  return useQuery({
    queryKey: ["liga", "catalogo", "ampliado", idioma],
    enabled: activo,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/catalogo", { params: { query: { ampliado: true, estilos_nuevos: true } } });
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as CatalogoFicha;
    },
    staleTime: 10 * 60_000,
  });
}

/** Notas de una empresa dentro de la estrategia (hoja de empresa). */
export function useEmpresa(id: string, ticker: string) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "empresa", id, ticker],
    enabled: Boolean(id && ticker),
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

/** Ventana de cambios de una estrategia propia. Comparte caché con Mías. */
export function useVentanaFicha(id: string, activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "ventana"],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/estrategias/ventana");
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    select: (lista) => lista.find((v) => v.estrategia_id === id) ?? null,
    staleTime: 30_000,
  });
}
