"use client";

import { useEffect, useState } from "react";

/** Si la pantalla cumple una consulta de medios. Empieza en falso y se ajusta al montar y al cambiar. */
export function useMedia(consulta: string): boolean {
  return useMediaResuelta(consulta) ?? false;
}

/** Igual, pero null hasta medir: para no pintar (ni pedir) la vista equivocada en el primer render. */
export function useMediaResuelta(consulta: string): boolean | null {
  const [cumple, setCumple] = useState<boolean | null>(null);
  useEffect(() => {
    const medio = window.matchMedia(consulta);
    const ajustar = () => setCumple(medio.matches);
    ajustar();
    medio.addEventListener("change", ajustar);
    return () => medio.removeEventListener("change", ajustar);
  }, [consulta]);
  return cumple;
}
