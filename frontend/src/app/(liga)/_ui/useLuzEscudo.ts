"use client";

import { useEffect } from "react";

/** Tiñe la luz de la página con el color de una estrategia mientras la pantalla está abierta. */
export function useLuzEscudo(color: string | null): void {
  useEffect(() => {
    const lg = document.querySelector<HTMLElement>(".lg");
    if (!lg || !color) return;
    lg.style.setProperty("--mi-luz-color", color);
    return () => {
      // Con una pantalla teñida aún en pie el color se queda: quitarlo daría un fogonazo petróleo.
      if (!lg.querySelector('main[data-luz-escudo="1"]')) lg.style.removeProperty("--mi-luz-color");
    };
  }, [color]);
}
