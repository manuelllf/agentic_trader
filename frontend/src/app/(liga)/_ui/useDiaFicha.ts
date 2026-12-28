"use client";

import { useMemo } from "react";
import { useCache } from "@/lib/liga/cache";
import { getFichaDia } from "@/lib/liga/api";
import { puntosDia, type PuntoSerie } from "@/lib/liga/grafica";

/** Curva intradía de la estrategia, cacheada por ficha y solo mientras el periodo 1D está activo. */
export function useDiaFicha(id: string | null, activo: boolean) {
  const clave = activo && id ? `ficha:dia:${id}` : null;
  const { datos, cargando, fallo, refrescar } = useCache<Parameters<typeof puntosDia>[0] | string>(
    clave,
    (senal) => getFichaDia(id as string, senal),
    60_000,
  );
  const serie = useMemo<PuntoSerie[] | null>(
    () => (datos && typeof datos === "object" ? puntosDia(datos) : null),
    [datos],
  );
  return {
    serie,
    cargando: Boolean(clave) && cargando,
    error: typeof datos === "string" ? datos : fallo ? "" : null,
    reintentar: refrescar,
  };
}
