"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

export type EstadoCapsula = {
  compacta: boolean;
  ultimaY: number;
  dir: -1 | 0 | 1;
  acumulado: number;
};

export const UMBRAL_BAJAR_PX = 24;
export const UMBRAL_SUBIR_PX = 16;
export const UMBRAL_ARRIBA_PX = 8;
export const MIN_SCROLL_PAGINA_PX = 120;

export function crearEstadoCapsula(scrollY = 0, maxScroll = 0): EstadoCapsula {
  const max = Math.max(0, maxScroll);
  const y = Math.max(0, Math.min(max, scrollY));
  return { compacta: false, ultimaY: y, dir: 0, acumulado: 0 };
}

/** Decide entre cápsula entera o compacta con histéresis por dirección y sin rebote en extremos. */
export function pasoCapsula(
  estado: EstadoCapsula,
  scrollYBruto: number,
  maxScrollBruto: number,
  bloqueada = false,
): EstadoCapsula {
  const maxScroll = Math.max(0, maxScrollBruto);
  const y = Math.max(0, Math.min(maxScroll, scrollYBruto));
  if (maxScroll < MIN_SCROLL_PAGINA_PX || y <= UMBRAL_ARRIBA_PX) {
    return { compacta: false, ultimaY: y, dir: 0, acumulado: 0 };
  }
  const delta = y - estado.ultimaY;
  if (Math.abs(delta) < 1) return estado;
  if (bloqueada) return { ...estado, ultimaY: y, dir: 0, acumulado: 0 };
  const dir: -1 | 1 = delta > 0 ? 1 : -1;
  const acumulado = dir === estado.dir ? estado.acumulado + Math.abs(delta) : Math.abs(delta);
  if (dir === 1 && !estado.compacta && acumulado >= UMBRAL_BAJAR_PX) {
    return { compacta: true, ultimaY: y, dir, acumulado: 0 };
  }
  if (dir === -1 && estado.compacta && acumulado >= UMBRAL_SUBIR_PX) {
    return { compacta: false, ultimaY: y, dir, acumulado: 0 };
  }
  return { compacta: estado.compacta, ultimaY: y, dir, acumulado };
}

/** Reajusta el tope de scroll tras un resize o cambio de alto sin interpretar delta del usuario. */
export function reajustarCapsula(
  estado: EstadoCapsula,
  scrollYBruto: number,
  maxScrollBruto: number,
): EstadoCapsula {
  const maxScroll = Math.max(0, maxScrollBruto);
  const y = Math.max(0, Math.min(maxScroll, scrollYBruto));
  if (maxScroll < MIN_SCROLL_PAGINA_PX || y <= UMBRAL_ARRIBA_PX) {
    return { compacta: false, ultimaY: y, dir: 0, acumulado: 0 };
  }
  return { ...estado, ultimaY: y, dir: 0, acumulado: 0 };
}

function leerMaxScroll(): number {
  const raiz = document.scrollingElement ?? document.documentElement;
  let scrollH = raiz?.scrollHeight ?? 0;
  if (scrollH === 0) scrollH = document.body?.scrollHeight ?? 0;
  return Math.max(0, scrollH - (window.innerHeight || 0));
}

/** Alterna la clase `capsula-compacta` en la barra sin temporizadores ni progreso por fotograma. */
export function useCapsulaEncolhe(el: HTMLElement | null) {
  const ruta = usePathname();
  useEffect(() => {
    if (!el) return;
    const medio = window.matchMedia?.("(min-width: 1024px)");
    let estado = crearEstadoCapsula(0, 0);
    let dedoEnBarra = false;
    const punteros = new Set<number>();
    let raf = 0;
    let nativo = false;
    let programando = false;
    let pendiente: "scroll" | "resize" | null = null;
    let activo = false;

    const pintar = () => {
      el.classList.toggle("capsula-compacta", estado.compacta);
    };
    const expandir = () => {
      estado = crearEstadoCapsula(window.scrollY, leerMaxScroll());
      pintar();
    };
    const aplicarPendiente = () => {
      programando = false;
      raf = 0;
      nativo = false;
      const accion = pendiente;
      pendiente = null;
      if (accion === "scroll") {
        estado = pasoCapsula(estado, window.scrollY, leerMaxScroll(), dedoEnBarra);
        pintar();
      } else if (accion === "resize") {
        estado = reajustarCapsula(estado, window.scrollY, leerMaxScroll());
        pintar();
      }
    };
    const programar = (accion: "scroll" | "resize") => {
      pendiente = accion;
      if (raf || programando) return;
      if (typeof window.requestAnimationFrame === "function") {
        nativo = true;
        programando = true;
        const id = window.requestAnimationFrame(aplicarPendiente);
        if (programando) raf = id;
      } else {
        raf = -1;
        aplicarPendiente();
      }
    };
    const cancelarMarco = () => {
      if (!raf && !programando) return;
      if (nativo && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(raf);
      raf = 0;
      nativo = false;
      programando = false;
      pendiente = null;
    };
    const alDesplazar = () => {
      programar("scroll");
    };
    const alRedimensionar = () => {
      programar("resize");
    };
    const alBajarPuntero = (ev: PointerEvent) => {
      punteros.add(ev.pointerId);
      dedoEnBarra = true;
      cancelarMarco();
      expandir();
    };
    const alSoltarPuntero = (ev: PointerEvent) => {
      punteros.delete(ev.pointerId);
      if (punteros.size === 0 && dedoEnBarra) {
        dedoEnBarra = false;
        const max = leerMaxScroll();
        estado = { ...estado, ultimaY: Math.max(0, Math.min(max, window.scrollY)), dir: 0, acumulado: 0 };
      }
    };
    const alEnfocar = () => {
      cancelarMarco();
      expandir();
    };
    const iniciar = () => {
      dedoEnBarra = false;
      punteros.clear();
      estado = crearEstadoCapsula(window.scrollY, leerMaxScroll());
      pintar();
      window.addEventListener("scroll", alDesplazar, { passive: true });
      window.addEventListener("resize", alRedimensionar, { passive: true });
      window.addEventListener("pointerup", alSoltarPuntero, { passive: true });
      window.addEventListener("pointercancel", alSoltarPuntero, { passive: true });
      el.addEventListener("pointerdown", alBajarPuntero, { passive: true });
      el.addEventListener("focusin", alEnfocar);
      el.addEventListener("capsula-expandir", alEnfocar);
      activo = true;
    };
    const detener = () => {
      if (!activo) return;
      activo = false;
      cancelarMarco();
      window.removeEventListener("scroll", alDesplazar);
      window.removeEventListener("resize", alRedimensionar);
      window.removeEventListener("pointerup", alSoltarPuntero);
      window.removeEventListener("pointercancel", alSoltarPuntero);
      el.removeEventListener("pointerdown", alBajarPuntero);
      el.removeEventListener("focusin", alEnfocar);
      el.removeEventListener("capsula-expandir", alEnfocar);
      el.classList.remove("capsula-compacta");
    };
    const sincronizarMedio = () => {
      if (medio?.matches) detener();
      else if (!activo) iniciar();
    };

    sincronizarMedio();
    if (typeof medio?.addEventListener === "function") medio.addEventListener("change", sincronizarMedio);
    else medio?.addListener?.(sincronizarMedio);
    return () => {
      if (typeof medio?.removeEventListener === "function") medio.removeEventListener("change", sincronizarMedio);
      else medio?.removeListener?.(sincronizarMedio);
      detener();
    };
  }, [el, ruta]);
}
