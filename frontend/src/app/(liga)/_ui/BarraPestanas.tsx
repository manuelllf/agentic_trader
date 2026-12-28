"use client";

import { Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import { usePathname } from "next/navigation";
import { EstadoEnlace } from "./EstadoEnlace";
import { useCapsulaEncolhe } from "./useCapsulaEncolhe";
import { PESTANAS, activaEn, etiquetaDe, indiceDePestana, terminarTransicion, useNavegacionLiga } from "./navegacionLiga";

export { indiceDePestana, navegarConTransicion, terminarTransicion } from "./navegacionLiga";

/** Va en el layout de la liga: cierra la transición en cada cambio de ruta, tenga o no barra. */
export function CierreDeTransicion() {
  const ruta = usePathname();
  useLayoutEffect(() => { terminarTransicion(); }, [ruta]);
  return null;
}

/** Centro horizontal de la pestaña `i` dentro de la pista interior de la barra. */
export function centroPestana(indice: number, interiorX: number, anchoPestana: number): number {
  return interiorX + (indice + 0.5) * anchoPestana;
}

/** Pestaña más cercana a una x del dedo, dentro del rango de la barra. */
export function indiceCercano(x: number, interiorX: number, anchoPestana: number, total: number): number {
  return Math.max(0, Math.min(total - 1, Math.round((x - interiorX) / anchoPestana - 0.5)));
}

/** Banda elástica al pasar de los extremos: el exceso se mueve amortiguado y con tope. */
export function goma(exceso: number): number {
  const amortiguado = exceso * 0.35;
  return Math.sign(exceso) * Math.min(Math.abs(amortiguado), 24);
}

/** Centro al que va la pastilla: el dedo 1:1 entre los extremos y con goma fuera de ellos. */
export function centroAlSeguir(xDedo: number, desplazamiento: number, interiorX: number, anchoPestana: number, total: number): number {
  const bruto = xDedo - desplazamiento;
  const minimo = centroPestana(0, interiorX, anchoPestana);
  const maximo = centroPestana(total - 1, interiorX, anchoPestana);
  if (bruto < minimo) return minimo + goma(bruto - minimo);
  if (bruto > maximo) return maximo + goma(bruto - maximo);
  return bruto;
}

const UMBRAL_ENGANCHE_MS = 180;
const UMBRAL_MOVIMIENTO_PX = 8;
const CANCELAR_ARRIBA_PX = 60;
const ASIENTO_MS = 320;
const SUPRIMIR_CLIC_MS = 400;

type Seguimiento = {
  id: number;
  x0: number;
  ultimaX: number;
  activo: boolean;
  cancelado: boolean;
  cercano: number;
  porTemporizador: boolean;
  movido: boolean;
  temporizador: ReturnType<typeof setTimeout> | null;
};

function BarraPestanasInterna() {
  const t = useTranslations();
  const { ruta, hrefDe, origenFicha, alAcercar, alClicar, pendienteDe } = useNavegacionLiga();
  const indice = indiceDePestana(PESTANAS.find((p) => activaEn(p.clave, ruta, origenFicha))?.clave ?? null);
  const [barra, setBarra] = useState<HTMLElement | null>(null);
  useCapsulaEncolhe(barra);
  const pastillaRef = useRef<HTMLSpanElement | null>(null);
  const sigueRef = useRef<Seguimiento | null>(null);
  const marcoRef = useRef(0);
  const asientoTimerRef = useRef(0);
  const limpiarTrasNavRef = useRef(0);
  const suprimirClicRef = useRef(false);
  const suprimirTimerRef = useRef(0);
  const desdeAsientoRef = useRef(false);

  const cancelarRaf = () => {
    if (marcoRef.current) { cancelAnimationFrame(marcoRef.current); marcoRef.current = 0; }
  };

  const detenerAsiento = () => {
    if (asientoTimerRef.current) { window.clearTimeout(asientoTimerRef.current); asientoTimerRef.current = 0; }
    if (limpiarTrasNavRef.current) { window.clearTimeout(limpiarTrasNavRef.current); limpiarTrasNavRef.current = 0; }
  };

  const cancelarSupresion = () => {
    if (suprimirTimerRef.current) { window.clearTimeout(suprimirTimerRef.current); suprimirTimerRef.current = 0; }
    suprimirClicRef.current = false;
  };

  const programarFinSupresion = () => {
    if (suprimirTimerRef.current) window.clearTimeout(suprimirTimerRef.current);
    suprimirTimerRef.current = window.setTimeout(() => {
      suprimirTimerRef.current = 0;
      suprimirClicRef.current = false;
    }, SUPRIMIR_CLIC_MS);
  };

  const limpiarPastilla = () => {
    const pastilla = pastillaRef.current;
    if (pastilla) {
      pastilla.style.transition = "";
      pastilla.style.transform = "";
    }
    barra?.classList.remove("deslizando");
    barra?.querySelectorAll("a.bajo-pastilla").forEach((a) => a.classList.remove("bajo-pastilla"));
  };

  // Al completar la navegación, --indice ya coincide con el destino y se retira el translateX temporal.
  useLayoutEffect(() => {
    detenerAsiento();
    limpiarPastilla();
  }, [indice, ruta]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    const s = sigueRef.current;
    if (s?.temporizador) clearTimeout(s.temporizador);
    sigueRef.current = null;
    cancelarRaf();
    detenerAsiento();
    if (suprimirTimerRef.current) window.clearTimeout(suprimirTimerRef.current);
  }, []);

  const geometria = () => {
    const nav = barra;
    const pastilla = pastillaRef.current;
    if (!nav || !pastilla || indice === null) return null;
    const rect = nav.getBoundingClientRect();
    const interiorX = rect.left + 4;
    const anchoPestana = (rect.width - 8) / PESTANAS.length;
    const centroBase = centroPestana(indice, interiorX, anchoPestana);
    return { nav, pastilla, rect, interiorX, anchoPestana, centroBase };
  };

  const marcarBajo = (nav: HTMLElement, cercano: number) => {
    nav.querySelectorAll("a").forEach((a, i) => a.classList.toggle("bajo-pastilla", i === cercano));
  };

  const asentarPastilla = (destinoX: number | null, alTerminar?: () => void) => {
    const g = geometria();
    if (!g) return;
    detenerAsiento();
    const destino = destinoX === null ? g.centroBase : destinoX;
    const dx = destino - g.centroBase;
    const reducido = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    g.pastilla.style.transition = reducido ? "none" : `transform ${ASIENTO_MS}ms cubic-bezier(.32, .72, 0, 1)`;
    g.pastilla.style.transform = `translateX(${dx}px) scale(1)`;
    if (reducido) {
      alTerminar?.();
    } else {
      asientoTimerRef.current = window.setTimeout(() => {
        asientoTimerRef.current = 0;
        alTerminar?.();
      }, ASIENTO_MS);
    }
  };

  const aplicarMovimiento = (x: number) => {
    const g = geometria();
    const s = sigueRef.current;
    if (!g || !s?.activo) return;
    const reducido = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const centro = reducido
      ? centroPestana(indiceCercano(x, g.interiorX, g.anchoPestana, PESTANAS.length), g.interiorX, g.anchoPestana)
      : centroAlSeguir(x, 0, g.interiorX, g.anchoPestana, PESTANAS.length);
    const cercano = indiceCercano(centro, g.interiorX, g.anchoPestana, PESTANAS.length);
    if (cercano !== s.cercano) {
      s.cercano = cercano;
      marcarBajo(g.nav, cercano);
      alAcercar(PESTANAS[cercano]!.clave, hrefDe(PESTANAS[cercano]!.clave, PESTANAS[cercano]!.href))();
      try { navigator.vibrate?.(8); } catch { /* sin vibración disponible */ }
    }
    g.pastilla.style.transform = `translateX(${centro - g.centroBase}px) scale(${reducido ? 1 : 1.08})`;
  };

  const activar = (s: Seguimiento) => {
    if (s.activo || s.cancelado) return;
    if (s.temporizador) { clearTimeout(s.temporizador); s.temporizador = null; }
    s.activo = true;
    const g = geometria();
    if (!g) return;
    // La captura se toma solo al enganchar el arrastre para no desviar el clic de un toque normal.
    try { g.nav.setPointerCapture?.(s.id); } catch { /* ya liberado */ }
    g.nav.classList.add("deslizando");
    g.nav.dispatchEvent(new CustomEvent("capsula-expandir"));
    suprimirClicRef.current = true;
    marcarBajo(g.nav, s.cercano);
    aplicarMovimiento(s.ultimaX);
    alAcercar(PESTANAS[s.cercano]!.clave, hrefDe(PESTANAS[s.cercano]!.clave, PESTANAS[s.cercano]!.href))();
  };

  const alBajar = (evento: ReactPointerEvent<HTMLElement>) => {
    if (indice === null) return;
    if (evento.pointerType === "mouse" && evento.button !== 0) return;
    if (sigueRef.current) {
      // Segundo dedo: cancela el deslizamiento sin navegar.
      const previo = sigueRef.current;
      previo.cancelado = true;
      if (previo.temporizador) { clearTimeout(previo.temporizador); previo.temporizador = null; }
      cancelarRaf();
      sigueRef.current = null;
      if (previo.activo) {
        programarFinSupresion();
        asentarPastilla(null, limpiarPastilla);
      }
      return;
    }
    if (asientoTimerRef.current) {
      detenerAsiento();
      limpiarPastilla();
    }
    cancelarSupresion();
    if (!geometria()) return;
    const s: Seguimiento = {
      id: evento.pointerId,
      x0: evento.clientX,
      ultimaX: evento.clientX,
      activo: false,
      cancelado: false,
      cercano: indice,
      porTemporizador: false,
      movido: false,
      temporizador: setTimeout(() => { s.porTemporizador = true; activar(s); }, UMBRAL_ENGANCHE_MS),
    };
    sigueRef.current = s;
  };

  const alMover = (evento: ReactPointerEvent<HTMLElement>) => {
    const s = sigueRef.current;
    if (!s || s.id !== evento.pointerId || s.cancelado) return;
    s.ultimaX = evento.clientX;
    if (!s.activo) {
      if (Math.abs(evento.clientX - s.x0) > UMBRAL_MOVIMIENTO_PX) activar(s);
      else return;
    } else if (s.porTemporizador && Math.abs(evento.clientX - s.x0) > UMBRAL_MOVIMIENTO_PX) {
      s.movido = true;
    }
    evento.preventDefault();
    if (!marcoRef.current) {
      marcoRef.current = requestAnimationFrame(() => {
        marcoRef.current = 0;
        if (sigueRef.current) aplicarMovimiento(sigueRef.current.ultimaX);
      });
    }
  };

  const alSoltar = (evento: ReactPointerEvent<HTMLElement>) => {
    const s = sigueRef.current;
    if (!s || s.id !== evento.pointerId) return;
    sigueRef.current = null;
    if (s.temporizador) { clearTimeout(s.temporizador); s.temporizador = null; }
    cancelarRaf();
    if (!s.activo || s.cancelado) return;
    programarFinSupresion();
    const g = geometria();
    if (!g || indice === null) return;
    const arriba = evento.clientY < g.rect.top - CANCELAR_ARRIBA_PX;
    const centro = centroAlSeguir(evento.clientX, 0, g.interiorX, g.anchoPestana, PESTANAS.length);
    const cercano = indiceCercano(centro, g.interiorX, g.anchoPestana, PESTANAS.length);
    if (arriba || cercano === indice) {
      // Toque lento sin arrastre: dispara la pestana inicial como si fuera un clic normal.
      if (!arriba && s.porTemporizador && !s.movido) {
        const enlace = g.nav.querySelectorAll<HTMLAnchorElement>("a")[indice];
        asentarPastilla(null, limpiarPastilla);
        desdeAsientoRef.current = true;
        try { enlace?.click(); } finally { desdeAsientoRef.current = false; }
        return;
      }
      asentarPastilla(null, limpiarPastilla);
      return;
    }
    const destino = centroPestana(cercano, g.interiorX, g.anchoPestana);
    const enlace = g.nav.querySelectorAll<HTMLAnchorElement>("a")[cercano];
    asentarPastilla(destino, () => {
      g.nav.classList.remove("deslizando");
      g.nav.querySelectorAll("a.bajo-pastilla").forEach((a) => a.classList.remove("bajo-pastilla"));
      desdeAsientoRef.current = true;
      try { enlace?.click(); } finally { desdeAsientoRef.current = false; }
      limpiarTrasNavRef.current = window.setTimeout(limpiarPastilla, 1200);
    });
  };

  const alCancelar = (evento: ReactPointerEvent<HTMLElement>) => {
    const s = sigueRef.current;
    if (!s || s.id !== evento.pointerId) return;
    sigueRef.current = null;
    if (s.temporizador) { clearTimeout(s.temporizador); s.temporizador = null; }
    cancelarRaf();
    if (s.activo && !s.cancelado) {
      programarFinSupresion();
      asentarPastilla(null, limpiarPastilla);
    }
  };

  const alClicCaptura = (evento: ReactMouseEvent<HTMLElement>) => {
    if (desdeAsientoRef.current) return;
    if (suprimirClicRef.current) {
      evento.preventDefault();
      evento.stopPropagation();
      cancelarSupresion();
    }
  };

  return (
    <nav ref={setBarra} className={`tabbar${indice === null ? " sin-activa" : ""}`} aria-label={t("common_secciones")}
      style={indice === null ? undefined : ({ "--indice": indice } as CSSProperties)}
      onPointerDown={alBajar} onPointerMove={alMover} onPointerUp={alSoltar} onPointerCancel={alCancelar}
      onClickCapture={alClicCaptura}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}>
      <span className="barra-fondo" aria-hidden="true" />
      <span ref={pastillaRef} className="barra-pastilla" aria-hidden="true" />
      {PESTANAS.map((p, i) => {
        const activa = activaEn(p.clave, ruta, origenFicha);
        const destino = hrefDe(p.clave, p.href);
        return (
          <Link key={p.clave} href={destino} prefetch={false} draggable={false} aria-current={activa ? "page" : undefined}
            style={{ "--ti": i } as CSSProperties}
            onMouseEnter={alAcercar(p.clave, destino)} onFocus={alAcercar(p.clave, destino)}
            onTouchStart={alAcercar(p.clave, destino)}
            onClick={alClicar(destino, activa)}>
            <EstadoEnlace texto={t(etiquetaDe(p.clave, ruta))} icono={p.icono} pendiente={pendienteDe(destino)} />
          </Link>
        );
      })}
    </nav>
  );
}

/** useSearchParams exige un límite Suspense dentro de la propia barra. */
export function BarraPestanas() {
  return (
    <Suspense fallback={null}>
      <BarraPestanasInterna />
    </Suspense>
  );
}
