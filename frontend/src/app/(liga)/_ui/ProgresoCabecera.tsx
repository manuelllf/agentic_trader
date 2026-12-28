"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** Progreso 0→1 de los primeros 64 px de scroll en `--cab-p` y corte directo en `data-cab-fija`. */
export function ProgresoCabecera() {
  const pathname = usePathname();

  useEffect(() => {
    const raiz = document.documentElement;
    let turno = 0;
    const aplicar = () => {
      turno = 0;
      const y = Math.max(0, window.scrollY || 0);
      const p = Math.min(1, y / 64);
      raiz.style.setProperty("--cab-p", String(p));
      raiz.toggleAttribute("data-cab-fija", y >= 32);
    };
    const alDesplazar = () => {
      if (!turno) turno = window.requestAnimationFrame(aplicar);
    };
    aplicar();
    window.addEventListener("scroll", alDesplazar, { passive: true });
    window.addEventListener("resize", alDesplazar, { passive: true });
    return () => {
      if (turno) window.cancelAnimationFrame(turno);
      window.removeEventListener("scroll", alDesplazar);
      window.removeEventListener("resize", alDesplazar);
      raiz.style.removeProperty("--cab-p");
      raiz.removeAttribute("data-cab-fija");
    };
  }, [pathname]);
  return null;
}
