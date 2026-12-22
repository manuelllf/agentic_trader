import { useQuery } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";

// Lecturas de la liga que usan varias funciones (la portada y el número de avisos).

export function usePortada() {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "portada"],
    queryFn: async ({ signal }) => {
      const { data, response } = await api.GET("/liga/publico/portada", { signal });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}

/** Datos de la cuenta (alias, plan, si puede crear ligas). Requiere sesión. */
export function useYo(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "yo"],
    enabled: activa,
    queryFn: async ({ signal }) => {
      const { data, response } = await api.GET("/liga/yo", { signal });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}

/** Resultado de esta jornada y puesto de cada estrategia de la cuenta (el mismo dato que el widget). Requiere sesión. */
export function useResultadosYo(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "yo", "widget"],
    enabled: activa,
    queryFn: async ({ signal }) => {
      const { data, response } = await api.GET("/liga/yo/widget", { signal });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}

/** Cuántos avisos quedan sin leer, para el número de la campana. Requiere sesión. */
export function useAvisosSinLeer(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "avisos", "sin-leer"],
    enabled: activa,
    queryFn: async ({ signal }) => {
      const { data, response } = await api.GET("/liga/avisos/lista", { signal });
      if (!data) throw new ErrorApi(response.status);
      return data.sin_leer;
    },
    staleTime: 60_000,
  });
}

/** Las estrategias de la cuenta. Requiere sesión; sin ella el servidor responde 401. */
export function useMisEstrategias(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "estrategias"],
    enabled: activa,
    queryFn: async ({ signal }) => {
      const { data, response } = await api.GET("/liga/estrategias", { signal });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}
