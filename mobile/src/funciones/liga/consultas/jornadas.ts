import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/compartido/api/Api";

export type Signo = "+" | "-" | "0";

/** Una jornada de la tarjeta: un signo por estrategia, en el orden de la tabla. */
export type VistaJornada = {
  id: number;
  numero: number;
  enJuego: boolean;
  signos: Signo[];
  ganan: number;
  total: number;
  /** Rentabilidad del S&P en la jornada; null si aún no hay dato. */
  sp: number | null;
  /** Formada pero aún no empezada: enseña cuándo empieza en vez del S&P. */
  pendiente?: boolean;
  diaInicio?: string;
};

/**
 * Las últimas jornadas cerradas, en una sola consulta al servidor (la misma para todos los usuarios,
 * así que se cachea en el servidor y en el dispositivo). La jornada en juego la pone la pantalla.
 */
export function useJornadasCerradas(cuantas = 9) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "jornadas-cerradas", cuantas],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<VistaJornada[]> => {
      const { data, response } = await api.GET("/liga/publico/jornadas-recientes", {
        params: { query: { cuantas } },
      });
      if (!data) throw new Error(`estado ${response.status}`);
      return data.jornadas.map((j) => ({
        id: j.id,
        numero: j.numero,
        enJuego: false,
        signos: j.signos,
        ganan: j.ganan,
        total: j.total,
        sp: j.sp == null ? null : Number(j.sp),
      }));
    },
  });
}
