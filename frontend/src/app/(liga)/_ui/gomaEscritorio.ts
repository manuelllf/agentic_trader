"use client";

import { useEffect } from "react";

// Cifra de rueda pasada a desplazamiento elastico: se frena al alejarse y topa a 56 px.
export function desplazamientoGoma(actual: number, deltaY: number, borde: "tope" | "fondo"): number {
  const factor = 0.35 * (1 - Math.min(Math.abs(actual) / 180, 0.7));
  const siguiente = actual - deltaY * factor;
  return borde === "tope" ? Math.min(56, Math.max(0, siguiente)) : Math.max(-56, Math.min(0, siguiente));
}

/** Goma solo donde no hay rebote nativo: puntero fino, sin Safari de escritorio (ya rebota) ni movimiento reducido. */
export function useGomaEscritorio(el: HTMLElement | null) {
  useEffect(() => {
    if (!el || typeof window.matchMedia !== "function") return;
    if (!window.matchMedia("(pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ua = navigator.userAgent;
    if (/Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return;

    let desplazamiento = 0;
    let temporizador: ReturnType<typeof setTimeout> | null = null;

    const soltar = () => {
      el.style.transition = "transform .5s cubic-bezier(.2,.9,.25,1.2)";
      el.style.transform = "";
      desplazamiento = 0;
    };

    const alRueda = (e: WheelEvent) => {
      if (!(e.target instanceof Node) || !el.contains(e.target)) return;
      // Un panel interior con scroll propio manda: ahi no se roba el gesto.
      let nodo = e.target as Element;
      while (nodo && nodo !== el) {
        const estilo = getComputedStyle(nodo);
        if (/(auto|scroll)/.test(estilo.overflowY) && nodo.scrollHeight > nodo.clientHeight) return;
        nodo = nodo.parentElement as Element;
      }
      const tope = window.scrollY <= 0;
      const fondo = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
      const borde = tope && e.deltaY < 0 ? "tope" : fondo && e.deltaY > 0 ? "fondo" : null;
      if (!borde) return;
      e.preventDefault();
      desplazamiento = desplazamientoGoma(desplazamiento, e.deltaY, borde);
      el.style.transition = "none";
      el.style.transform = `translate3d(0, ${desplazamiento}px, 0)`;
      if (temporizador) clearTimeout(temporizador);
      temporizador = setTimeout(soltar, 160);
    };

    window.addEventListener("wheel", alRueda, { passive: false });
    return () => {
      window.removeEventListener("wheel", alRueda);
      if (temporizador) clearTimeout(temporizador);
      el.style.transform = "";
      el.style.transition = "";
    };
  }, [el]);
}
