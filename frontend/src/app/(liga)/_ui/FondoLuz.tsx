"use client";

import { useEffect, useRef } from "react";

/** Avance de la luz al bajar: a los 480 px la página ya fundió a su tono profundo. */
export function progresoLuz(desplazamiento: number): number {
  return Math.max(0, Math.min(1, desplazamiento / 480));
}

/** La escena viaja con el dedo: sube 1 px por cada px de scroll hasta 844, como en la maqueta. */
export function desplazamientoViaje(desplazamiento: number): number {
  return Math.max(0, Math.min(844, desplazamiento));
}

/** Capas fijas de la luz de página: la escena viaja con el scroll y la profunda funde a su tono, sin tocar el documento. */
export function FondoLuz() {
  const base = useRef<HTMLDivElement>(null);
  const profundo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const capaBase = base.current;
    const capa = profundo.current;
    if (!capaBase || !capa) return;
    const reduccion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const escritorio = window.matchMedia?.("(min-width: 1024px)");
    let raf = 0;
    let activo = false;
    const aplicar = () => {
      raf = 0;
      capa.style.opacity = String(progresoLuz(window.scrollY));
      capaBase.style.transform = `translate3d(0px, ${-desplazamientoViaje(window.scrollY)}px, 0px)`;
    };
    const alDesplazar = () => {
      if (!raf) raf = requestAnimationFrame(aplicar);
    };
    const limpiar = () => {
      window.removeEventListener("scroll", alDesplazar);
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      capa.style.removeProperty("opacity");
      capaBase.style.removeProperty("transform");
      if (capa.getAttribute("style") === "") capa.removeAttribute("style");
      if (capaBase.getAttribute("style") === "") capaBase.removeAttribute("style");
    };
    const sincronizar = () => {
      const debe = !reduccion?.matches && !escritorio?.matches;
      if (debe === activo) return;
      activo = debe;
      if (!debe) { limpiar(); return; }
      window.addEventListener("scroll", alDesplazar, { passive: true });
      aplicar();
    };
    if (typeof reduccion?.addEventListener === "function") reduccion.addEventListener("change", sincronizar);
    else reduccion?.addListener?.(sincronizar);
    if (typeof escritorio?.addEventListener === "function") escritorio.addEventListener("change", sincronizar);
    else escritorio?.addListener?.(sincronizar);
    sincronizar();
    return () => {
      if (typeof reduccion?.removeEventListener === "function") reduccion.removeEventListener("change", sincronizar);
      else reduccion?.removeListener?.(sincronizar);
      if (typeof escritorio?.removeEventListener === "function") escritorio.removeEventListener("change", sincronizar);
      else escritorio?.removeListener?.(sincronizar);
      limpiar();
    };
  }, []);
  return (
    <>
      <div ref={base} className="luz-fondo luz-fondo-base" aria-hidden="true" />
      <div ref={profundo} className="luz-fondo luz-fondo-profundo" aria-hidden="true" />
    </>
  );
}
