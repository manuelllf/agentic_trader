import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "use-intl";
import { ErrorApi, useApi } from "@/compartido/api/Api";
import type { Catalogo, ContenidoBorrador, EmpresaBusqueda, Mercado, PreviewSeleccion, Receta } from "../modelo/tipos";

const CLAVE_NUEVA = "nueva";

/** Catálogo ampliado con respaldo al catálogo clásico si el servidor aún no soporta ampliado. */
export function useCatalogo() {
  const api = useApi();
  const idioma = useLocale() === "en" ? "en" : "es";
  return useQuery({
    queryKey: ["liga", "catalogo", "ampliado", idioma],
    queryFn: async () => {
      const ampliado = await api.GET("/liga/catalogo", { params: { query: { ampliado: true } } as never });
      if (ampliado.data) return ampliado.data as unknown as Catalogo;
      if (ampliado.response.status === 400 || ampliado.response.status === 422) {
        const clasico = await api.GET("/liga/catalogo");
        if (clasico.data) return clasico.data as unknown as Catalogo;
        throw new ErrorApi(clasico.response.status);
      }
      throw new ErrorApi(ampliado.response.status);
    },
    staleTime: 10 * 60_000,
  });
}

/** Una estrategia propia, para editarla. Requiere sesión. */
export function useEstrategiaPropia(id: string, activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "estrategias", id],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/estrategias/{id}", { params: { path: { id } } });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 0,
  });
}

/** La receta vigente de una estrategia (de su ficha). Null si todavía no tiene. */
export function useRecetaDeEstrategia(id: string, activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "ficha-receta", id],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/fichas/{id}", { params: { path: { id } } });
      if (!data) throw new ErrorApi(response.status);
      return (data.receta ?? null) as unknown as Receta | null;
    },
    staleTime: 0,
    meta: { persistir: false },
  });
}

/** Cuántas empresas pasa cada regla en la última foto del mercado (ampliado con respaldo). */
export function useMercado(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "catalogo", "mercado", "ampliado"],
    enabled: activa,
    queryFn: async () => {
      const ampliado = await api.GET("/liga/catalogo/mercado", { params: { query: { ampliado: true } } as never });
      if (ampliado.data) return ampliado.data as unknown as Mercado;
      if (ampliado.response.status === 400 || ampliado.response.status === 422) {
        const clasico = await api.GET("/liga/catalogo/mercado");
        if (clasico.data) return clasico.data as unknown as Mercado;
        throw new ErrorApi(clasico.response.status);
      }
      throw new ErrorApi(ampliado.response.status);
    },
    staleTime: 5 * 60_000,
  });
}

/** Comprueba si la cuenta ya tiene alguna estrategia (comparte caché con Mías). */
export function useTieneEstrategias(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "estrategias"],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/estrategias");
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    select: (data) => Array.isArray(data) && data.length > 0,
    staleTime: 60_000,
  });
}

/** El borrador guardado en el servidor, o null si no hay. Requiere sesión. */
export function useBorrador(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "borrador", CLAVE_NUEVA],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/borradores/{clave}", { params: { path: { clave: CLAVE_NUEVA } } });
      if (response.status === 404) return null;
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as { revision: number; contenido: ContenidoBorrador } | null;
    },
    staleTime: 0,
    gcTime: 0,
  });
}

/** Guarda el borrador con la revisión que tenía. Devuelve la revisión nueva. */
export function useGuardarBorrador() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ revision, contenido }: { revision: number; contenido: ContenidoBorrador }) => {
      const { data, response } = await api.PUT("/liga/borradores/{clave}", {
        params: { path: { clave: CLAVE_NUEVA } },
        body: { revision, contenido: contenido as never },
      });
      if (!data) throw new ErrorApi(response.status);
      return data.revision;
    },
    onSuccess: () => cliente.invalidateQueries({ queryKey: ["liga", "borrador", CLAVE_NUEVA] }),
  });
}

function cuerpoPrevia(receta: Receta, opciones?: { ticker?: string; muro?: boolean }) {
  return {
    idea: receta.idea,
    reglas: receta.reglas.map((r) => ({ clave: r.clave, params: r.params })),
    excluidas: receta.excluidas,
    pesos: receta.pesos,
    n_empresas: receta.n_empresas,
    reparto: receta.reparto,
    max_por_sector: receta.max_por_sector,
    ...(opciones?.muro ? { muro: true } : {}),
    ...(opciones?.ticker ? { ticker: opciones.ticker } : {}),
  };
}

/** La cartera que saldría hoy con esta receta (con muro de empresas conocidas). */
export function usePrevia(receta: Receta | null, activa: boolean, muro = true) {
  const api = useApi();
  const clave = receta ? JSON.stringify(cuerpoPrevia(receta, { muro })) : "";
  return useQuery({
    queryKey: ["liga", "crear", "previa", clave],
    enabled: activa && !!receta,
    queryFn: async () => {
      const { data, response } = await api.POST("/liga/seleccion/preview", { body: JSON.parse(clave) as never });
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as PreviewSeleccion;
    },
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    gcTime: 60_000,
    meta: { persistir: false },
  });
}

/** Por qué una empresa entra o no sale con esta receta. */
export function usePorQue() {
  const api = useApi();
  return useMutation({
    mutationFn: async ({ receta, ticker }: { receta: Receta; ticker: string }) => {
      const { data, response } = await api.POST("/liga/seleccion/preview", {
        body: cuerpoPrevia(receta, { ticker }) as never,
      });
      if (!data) throw new ErrorApi(response.status);
      const r = data as unknown as PreviewSeleccion;
      return r.explicacion ?? r.mensaje;
    },
  });
}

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
      return data as EmpresaBusqueda[];
    },
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
    placeholderData: keepPreviousData,
    meta: { persistir: false },
  });
}

/**
 * Convierte una frase libre en reglas propuestas, con cancelación. Devuelve también el catálogo con el que
 * leerlas: si llega una regla que la app no conoce (recién activada), lo refresca antes.
 */
export function useConvertirFrase() {
  const api = useApi();
  const cliente = useQueryClient();
  const idioma = useLocale() === "en" ? "en" : "es";
  return useMutation({
    mutationFn: async ({ frase, estrategiaId, signal }: { frase: string; estrategiaId?: string; signal?: AbortSignal }) => {
      const { data, response } = await api.POST("/liga/convertir", {
        body: { frase, estrategia_id: estrategiaId ?? null, ampliado: true },
        signal,
      });
      if (!data) throw new ErrorApi(response.status);
      const clave = ["liga", "catalogo", "ampliado", idioma];
      const conocida = (c: string) => cliente.getQueryData<Catalogo>(clave)?.reglas.some((r) => r.clave === c && r.frase);
      if (data.reglas.some((r) => !conocida(r.clave))) await cliente.refetchQueries({ queryKey: clave });
      return { respuesta: data as unknown, catalogo: cliente.getQueryData<Catalogo>(clave) };
    },
  });
}

/** Pide una medida que no existe todavía. El servidor la guarda para revisarla. */
export function useEnviarIntencion() {
  const api = useApi();
  return useMutation({
    mutationFn: async (texto: string) => {
      const { response } = await api.POST("/liga/intenciones", { body: { texto } });
      if (!response.ok) throw new ErrorApi(response.status);
    },
  });
}
