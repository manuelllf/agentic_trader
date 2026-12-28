"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { crearAlturaPaginador } from "./alturaPaginador";

/** Paginador horizontal nativo: la pagina de la prop manda si cambia por fuera, sin cortar el gesto ni saltar atras. */
export function usePaginadorHorizontal({
  activo,
  total,
  pagina,
  onPagina,
  clave,
}: {
  activo: boolean;
  total: number;
  pagina: number;
  onPagina: (idx: number) => void;
  clave?: string | number;
}) {
  const paginadorRef = useRef<HTMLDivElement | null>(null);
  // Distingue por valor si `pagina` es eco del propio paginador o un cambio externo real.
  const [estado, setEstado] = useState<{
    progreso: number | null;
    paginaProp: number;
    paginaPropia: number | null;
    clave: string | number | undefined;
  }>({ progreso: null, paginaProp: pagina, paginaPropia: null, clave });

  let progresoVisible = estado.progreso;
  if (clave !== estado.clave) {
    progresoVisible = null;
    setEstado({ progreso: null, paginaProp: pagina, paginaPropia: null, clave });
  } else if (pagina !== estado.paginaProp) {
    if (pagina === estado.paginaPropia) {
      setEstado({ ...estado, paginaProp: pagina });
    } else {
      progresoVisible = null;
      setEstado({ progreso: null, paginaProp: pagina, paginaPropia: null, clave });
    }
  }

  const colocadoRef = useRef(false);
  const paginaRef = useRef(pagina);
  const destinoProgramaticoRef = useRef<number | null>(null);
  const dedoAbajoRef = useRef(false);
  const pendienteExternaRef = useRef<number | null>(null);
  const [altura] = useState(crearAlturaPaginador);
  const montadoRef = useRef<{ el: HTMLElement; total: number } | null>(null);

  // Sin dependencias a propósito: el paginador puede montarse después (al terminar una carga) sin que cambie nada más.
  useLayoutEffect(() => {
    const el = paginadorRef.current;
    if (!activo || !el || total <= 0) {
      if (montadoRef.current) altura.soltar();
      montadoRef.current = null;
      return;
    }
    if (montadoRef.current?.el === el && montadoRef.current.total === total) return;
    montadoRef.current = { el, total };
    altura.colocar(el, Math.max(0, Math.min(total - 1, pagina)));
  });
  useEffect(() => () => altura.soltar(), [altura]);

  useEffect(() => {
    colocadoRef.current = false;
    destinoProgramaticoRef.current = null;
    pendienteExternaRef.current = null;
  }, [clave]);

  // Coloca al abrir y sincroniza ante un cambio externo real; si el dedo esta abajo, espera a que lo suelte.
  useEffect(() => {
    if (!activo) {
      colocadoRef.current = false;
      destinoProgramaticoRef.current = null;
      pendienteExternaRef.current = null;
      return;
    }
    if (total <= 0) return;
    const seguro = Math.max(0, Math.min(total - 1, pagina));
    const el = paginadorRef.current;
    if (!colocadoRef.current) {
      if (el && el.clientWidth > 0) {
        el.scrollLeft = seguro * el.clientWidth;
        colocadoRef.current = true;
        paginaRef.current = seguro;
      }
      return;
    }
    if (seguro === paginaRef.current || seguro === destinoProgramaticoRef.current) return;
    destinoProgramaticoRef.current = null;
    if (dedoAbajoRef.current) {
      pendienteExternaRef.current = seguro;
      return;
    }
    paginaRef.current = seguro;
    if (el && el.clientWidth > 0) {
      el.scrollLeft = seguro * el.clientWidth;
    }
  }, [activo, total, pagina, clave]);

  // Mantiene alineada la pagina actual al cambiar el ancho y devuelve control inmediato al tocar.
  useEffect(() => {
    if (!activo || total <= 0) return;
    const el = paginadorRef.current;
    const realinear = () => {
      const nodo = paginadorRef.current;
      if (!nodo || nodo.clientWidth <= 0) return;
      destinoProgramaticoRef.current = null;
      pendienteExternaRef.current = null;
      nodo.scrollLeft = Math.max(0, Math.min(total - 1, paginaRef.current)) * nodo.clientWidth;
    };
    const apoyarDedo = () => {
      dedoAbajoRef.current = true;
      destinoProgramaticoRef.current = null;
    };
    const liberarAnimacion = () => {
      destinoProgramaticoRef.current = null;
    };
    const soltarDedo = () => {
      dedoAbajoRef.current = false;
      const destino = pendienteExternaRef.current;
      if (destino === null) return;
      pendienteExternaRef.current = null;
      paginaRef.current = destino;
      const nodo = paginadorRef.current;
      if (nodo && nodo.clientWidth > 0) {
        nodo.scrollLeft = destino * nodo.clientWidth;
      }
      setEstado((prev) => ({ ...prev, progreso: destino, paginaPropia: destino }));
    };
    window.addEventListener("resize", realinear);
    window.addEventListener("touchend", soltarDedo, { passive: true });
    window.addEventListener("touchcancel", soltarDedo, { passive: true });
    window.addEventListener("pointerup", soltarDedo, { passive: true });
    window.addEventListener("pointercancel", soltarDedo, { passive: true });
    el?.addEventListener("touchstart", apoyarDedo, { passive: true });
    el?.addEventListener("pointerdown", apoyarDedo, { passive: true });
    el?.addEventListener("wheel", liberarAnimacion, { passive: true });
    el?.addEventListener("scrollend", liberarAnimacion);
    return () => {
      window.removeEventListener("resize", realinear);
      window.removeEventListener("touchend", soltarDedo);
      window.removeEventListener("touchcancel", soltarDedo);
      window.removeEventListener("pointerup", soltarDedo);
      window.removeEventListener("pointercancel", soltarDedo);
      el?.removeEventListener("touchstart", apoyarDedo);
      el?.removeEventListener("pointerdown", apoyarDedo);
      el?.removeEventListener("wheel", liberarAnimacion);
      el?.removeEventListener("scrollend", liberarAnimacion);
    };
  }, [activo, total, clave]);

  const irAPagina = useCallback((idx: number, suave = true) => {
    const seguro = Math.max(0, Math.min(Math.max(0, total - 1), idx));
    pendienteExternaRef.current = null;
    paginaRef.current = seguro;
    setEstado((prev) => ({ ...prev, progreso: seguro, paginaPropia: seguro }));
    onPagina(seguro);
    const el = paginadorRef.current;
    if (activo && el && el.clientWidth > 0) {
      colocadoRef.current = true;
      const objetivo = seguro * el.clientWidth;
      destinoProgramaticoRef.current = suave && Math.abs(el.scrollLeft - objetivo) > 1 ? seguro : null;
      el.scrollTo({ left: objetivo, behavior: suave ? "smooth" : "auto" });
    }
  }, [activo, total, onPagina]);

  const alScroll = useCallback(() => {
    const el = paginadorRef.current;
    if (!activo || !el || el.clientWidth <= 0 || total <= 0) return;
    colocadoRef.current = true;
    altura.mover(el);
    const destino = destinoProgramaticoRef.current;
    if (destino !== null) {
      if (Math.abs(el.scrollLeft - destino * el.clientWidth) <= 1) {
        destinoProgramaticoRef.current = null;
        setEstado((prev) => ({ ...prev, progreso: destino }));
      }
      return;
    }
    const max = Math.max(0, total - 1);
    const pos = Math.max(0, Math.min(max, el.scrollLeft / el.clientWidth));
    const idx = Math.max(0, Math.min(max, Math.round(pos)));
    if (idx !== paginaRef.current) {
      paginaRef.current = idx;
      setEstado((prev) => ({ ...prev, progreso: pos, paginaPropia: idx }));
      onPagina(idx);
    } else {
      setEstado((prev) => ({ ...prev, progreso: pos }));
    }
  }, [activo, total, onPagina, altura]);

  return { paginadorRef, progreso: progresoVisible ?? pagina, irAPagina, alScroll };
}
