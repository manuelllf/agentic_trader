import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorDeApi, useApi } from "@/compartido/api/Api";
import {
  cuerpoImportacion,
  type EmpresaBusquedaSeguimientoApi,
  type FicheroImportacion,
  type FilaImportacionOk,
  type PeriodoSerie,
  type PrevisualizacionImportacion,
  type TipoMovimiento,
} from "../modelo/seguimiento";

export type { TipoMovimiento };

export type { EmpresaBusquedaSeguimientoApi, FicheroImportacion };

const CLAVE_RESUMEN = ["liga", "seguimiento"] as const;
const claveDetalle = (id: string) => ["liga", "seguimiento", "cartera", id] as const;
const claveSerie = (id: string, per: PeriodoSerie) => ["liga", "seguimiento", "serie", id, per] as const;
const claveCoincidencias = (id: string) => ["liga", "seguimiento", "coincidencias", id] as const;

const REFRESCO_PRECIOS_MS = 120_000;

/** Resumen de Seguimiento con refresco de precios cada 120000 ms. Requiere sesión. */
export function useResumenSeguimiento(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: CLAVE_RESUMEN,
    enabled: activa,
    queryFn: async ({ signal }) => {
      const { data, error, response } = await api.GET("/liga/yo/seguimiento", { signal });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    staleTime: REFRESCO_PRECIOS_MS,
    refetchInterval: activa ? REFRESCO_PRECIOS_MS : false,
  });
}

/** Buscador del catálogo comprable: lo que ofrece se puede guardar después. Requiere sesión. */
export function useBuscarEmpresaSeguimiento(texto: string) {
  const api = useApi();
  const q = texto.trim();
  return useQuery({
    queryKey: ["liga", "seguimiento", "buscar-empresas", q] as const,
    enabled: q.length > 0,
    queryFn: async ({ signal }) => {
      const { data, error, response } = await api.GET("/liga/yo/seguimiento/empresas/buscar", {
        params: { query: { q } },
        signal,
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
    placeholderData: keepPreviousData,
    meta: { persistir: false },
  });
}

/** Detalle de cartera con posiciones agrupadas por el servidor. Requiere sesión. */
export function useDetalleCartera(id: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: claveDetalle(id ?? ""),
    enabled: id != null,
    queryFn: async ({ signal }) => {
      const { data, error, response } = await api.GET("/liga/yo/seguimiento/carteras/{id}", {
        params: { path: { id: id as string } },
        signal,
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    staleTime: REFRESCO_PRECIOS_MS,
    refetchInterval: id != null ? REFRESCO_PRECIOS_MS : false,
    // Lo anterior se queda visible hasta que llegue lo nuevo: sin hueco al refrescar.
    placeholderData: keepPreviousData,
  });
}

/** Serie de Semana o del mes para la curva: en Total ya viene en el detalle y no se pide. Requiere sesión. */
export function useSerieCartera(id: string | null, per: PeriodoSerie) {
  const api = useApi();
  return useQuery({
    queryKey: claveSerie(id ?? "", per),
    enabled: id != null && per !== "total",
    queryFn: async ({ signal }) => {
      const { data, error, response } = await api.GET("/liga/yo/seguimiento/carteras/{id}/serie", {
        params: { path: { id: id as string }, query: { per } },
        signal,
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    staleTime: REFRESCO_PRECIOS_MS,
    refetchInterval: id != null ? REFRESCO_PRECIOS_MS : false,
  });
}

/** Coincidencias de la cartera con su estrategia enlazada: solo se pide si hay estrategia. */
export function useCoincidenciasCartera(id: string | null, activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: claveCoincidencias(id ?? ""),
    enabled: id != null && activa,
    queryFn: async ({ signal }) => {
      const { data, error, response } = await api.GET("/liga/yo/seguimiento/carteras/{id}/coincidencias", {
        params: { path: { id: id as string } },
        signal,
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    staleTime: REFRESCO_PRECIOS_MS,
    refetchInterval: activa ? REFRESCO_PRECIOS_MS : false,
  });
}

/** Toda mutación de Seguimiento invalida el resumen; si toca una cartera, también su detalle y su serie. */
function useInvalidarSeguimiento() {
  const cliente = useQueryClient();
  return (carteraId?: string) => {
    void cliente.invalidateQueries({ queryKey: CLAVE_RESUMEN });
    if (carteraId) {
      void cliente.invalidateQueries({ queryKey: claveDetalle(carteraId) });
      void cliente.invalidateQueries({ queryKey: claveSerie(carteraId, "total") });
      void cliente.invalidateQueries({ queryKey: claveSerie(carteraId, "semana") });
      void cliente.invalidateQueries({ queryKey: claveSerie(carteraId, "mes") });
      void cliente.invalidateQueries({ queryKey: claveCoincidencias(carteraId) });
    }
  };
}

export function useCrearCartera() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({ nombre, estrategiaId }: { nombre: string; estrategiaId: string | null }) => {
      const { data, error, response } = await api.POST("/liga/yo/seguimiento/carteras", {
        body: { nombre, estrategia_id: estrategiaId },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: () => invalidar(),
  });
}

export function useEditarCartera() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({
      id,
      cambios,
    }: {
      id: string;
      cambios: { nombre?: string; estrategia_id?: string | null };
    }) => {
      const { data, error, response } = await api.PATCH("/liga/yo/seguimiento/carteras/{id}", {
        params: { path: { id } },
        body: cambios,
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: (_data, { id }) => invalidar(id),
  });
}

export function useBorrarCartera() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error, response } = await api.DELETE("/liga/yo/seguimiento/carteras/{id}", {
        params: { path: { id } },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: (_data, id) => invalidar(id),
  });
}

export function useCrearCompra() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({
      carteraId,
      datos,
    }: {
      carteraId: string;
      datos: { ticker: string; acciones: string; precio: string; fecha: string };
    }) => {
      const { data, error, response } = await api.POST("/liga/yo/seguimiento/carteras/{id}/compras", {
        params: { path: { id: carteraId } },
        body: datos,
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: (_data, { carteraId }) => invalidar(carteraId),
  });
}

export function useEditarCompra() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({
      carteraId,
      compraId,
      datos,
    }: {
      carteraId: string;
      compraId: string;
      datos: { acciones: string; precio: string; fecha: string };
    }) => {
      const { data, error, response } = await api.PATCH("/liga/yo/seguimiento/carteras/{id}/compras/{compra_id}", {
        params: { path: { id: carteraId, compra_id: compraId } },
        body: datos,
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: (_data, { carteraId }) => invalidar(carteraId),
  });
}

export function useBorrarCompra() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({ carteraId, compraId }: { carteraId: string; compraId: string }) => {
      const { data, error, response } = await api.DELETE("/liga/yo/seguimiento/carteras/{id}/compras/{compra_id}", {
        params: { path: { id: carteraId, compra_id: compraId } },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: (_data, { carteraId }) => invalidar(carteraId),
  });
}

export function useCrearMovimiento() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({
      carteraId,
      datos,
    }: {
      carteraId: string;
      datos: {
        tipo: TipoMovimiento;
        ticker: string;
        acciones?: string;
        precio?: string;
        importe?: string;
        fecha: string;
      };
    }) => {
      const { data, error, response } = await api.POST("/liga/yo/seguimiento/carteras/{id}/movimientos", {
        params: { path: { id: carteraId } },
        body: datos,
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: (_data, { carteraId }) => invalidar(carteraId),
  });
}

export function useEditarMovimiento() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({
      carteraId,
      movId,
      datos,
    }: {
      carteraId: string;
      movId: string;
      datos: { acciones?: string; precio?: string; importe?: string; fecha: string };
    }) => {
      const { data, error, response } = await api.PATCH("/liga/yo/seguimiento/carteras/{id}/movimientos/{mov_id}", {
        params: { path: { id: carteraId, mov_id: movId } },
        body: datos,
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: (_data, { carteraId }) => invalidar(carteraId),
  });
}

export function useBorrarMovimiento() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({ carteraId, movId }: { carteraId: string; movId: string }) => {
      const { data, error, response } = await api.DELETE("/liga/yo/seguimiento/carteras/{id}/movimientos/{mov_id}", {
        params: { path: { id: carteraId, mov_id: movId } },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: (_data, { carteraId }) => invalidar(carteraId),
  });
}

export function useCrearLista() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async (nombre: string) => {
      const { data, error, response } = await api.POST("/liga/yo/seguimiento/listas", { body: { nombre } });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: () => invalidar(),
  });
}

export function useEditarLista() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({ id, nombre }: { id: string; nombre: string }) => {
      const { data, error, response } = await api.PATCH("/liga/yo/seguimiento/listas/{id}", {
        params: { path: { id } },
        body: { nombre },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: () => invalidar(),
  });
}

export function useBorrarLista() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error, response } = await api.DELETE("/liga/yo/seguimiento/listas/{id}", {
        params: { path: { id } },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: () => invalidar(),
  });
}

export function useAnadirItemLista() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({ listaId, ticker }: { listaId: string; ticker: string }) => {
      const { data, error, response } = await api.POST("/liga/yo/seguimiento/listas/{id}/items", {
        params: { path: { id: listaId } },
        body: { ticker },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: () => invalidar(),
  });
}

export function useQuitarItemLista() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({ listaId, ticker }: { listaId: string; ticker: string }) => {
      const { data, error, response } = await api.DELETE("/liga/yo/seguimiento/listas/{id}/items/{ticker}", {
        params: { path: { id: listaId, ticker } },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: () => invalidar(),
  });
}

/** Sube el CSV o Excel sin guardarlo: la vista previa devuelve filas y errores por fila. */
export function usePrevisualizarImportacion() {
  const api = useApi();
  return useMutation({
    mutationFn: async ({
      fichero,
      carteraId = null,
    }: {
      fichero: FicheroImportacion;
      carteraId?: string | null;
    }): Promise<PrevisualizacionImportacion> => {
      const cuerpo = cuerpoImportacion(fichero, carteraId);
      const { data, error, response } = await api.POST("/liga/yo/seguimiento/importar/previsualizar", {
        // `openapi-fetch` manda el `FormData` tal cual cuando el cuerpo ya lo es.
        body: cuerpo as never,
        bodySerializer: (cuerpo) => cuerpo,
      });
      if (!data) throw errorDeApi(response.status, error);
      return data as PrevisualizacionImportacion;
    },
  });
}

export function useConfirmarImportacion() {
  const api = useApi();
  const invalidar = useInvalidarSeguimiento();
  return useMutation({
    mutationFn: async ({
      nombre,
      filas,
      carteraId = null,
    }: {
      nombre: string;
      filas: readonly FilaImportacionOk[];
      carteraId?: string | null;
    }) => {
      const { data, error, response } = await api.POST("/liga/yo/seguimiento/importar", {
        body: {
          nombre,
          ...(carteraId ? { cartera_id: carteraId } : {}),
          filas: filas.map((f) => ({
            fila: f.fila,
            ticker: f.ticker,
            tipo: f.tipo ?? "compra",
            acciones: f.acciones,
            precio: f.precio,
            ...(f.importe ? { importe: f.importe } : {}),
            fecha: f.fecha,
          })),
        },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: (data, vars) => invalidar(vars.carteraId ?? data.cartera_id ?? undefined),
  });
}
