"use client";

import { useEffect, useState } from "react";
import { getFicha, type CasaClave, type Ficha } from "./api";
import type { EscudoValor } from "../../app/(liga)/_ui/Escudo";
import { fijar, precargar } from "./cache";

/** Lo que ya se sabe de una estrategia antes de abrir su ficha: viene de la fila tocada.
 *  Solo pinta el encabezado; la ficha real llega detrás y sustituye la cifra en su sitio. */
export type SemillaFicha = {
  id: string;
  nombre?: string;
  escudo?: EscudoValor;
  casa?: CasaClave | null;
  autor?: string | null;
  esDueno?: boolean;
  rentabilidad?: number | null;
  difSp?: number | null;
};

export function claveSemilla(id: string): string {
  return `semilla:ficha:${id}`;
}

/** Deja el encabezado listo en caché para que la ficha pinte al instante, sin esqueleto. */
export function sembrarFicha(semilla: SemillaFicha | null | undefined): void {
  if (!semilla?.id || !semilla.nombre || !semilla.escudo) return;
  fijar(claveSemilla(semilla.id), semilla);
}

/** Ficha mínima con lo que la semilla ya sabe: solo para pintar el encabezado al instante. */
export function fichaDesdeSemilla(semilla: SemillaFicha | null | undefined, id: string): Ficha | null {
  if (!semilla?.nombre || !semilla.escudo) return null;
  return {
    id, nombre: semilla.nombre,
    escudo: {
      forma: semilla.escudo.forma, dibujo: semilla.escudo.dibujo, color1: semilla.escudo.color1,
      color2: semilla.escudo.color2 ?? null, iniciales: semilla.escudo.iniciales ?? null,
    },
    casa: semilla.casa ?? null, autor: semilla.autor ?? null, estado: "jugando",
    visibilidad: "publicada", es_dueno: semilla.esDueno ?? false, jornadas: [], receta: null, posiciones: [],
  };
}

/** Cifra de la semilla para el encabezado, cuando la fila ya la traía. */
export function cifraDesdeSemilla(semilla: SemillaFicha | null | undefined): { dif: number; propio: number; sp: number } | null {
  if (!semilla || semilla.difSp == null || semilla.rentabilidad == null) return null;
  const propio = Number(semilla.rentabilidad);
  return { dif: Number(semilla.difSp), propio, sp: propio - Number(semilla.difSp) };
}

/** Empieza a pedir la ficha antes del clic (dedo o ratón sobre la fila); `FichaContenido` lee la misma clave. */
export function precargarFicha(id: string, semilla?: SemillaFicha): void {
  if (semilla) sembrarFicha(semilla);
  precargar(`ficha:${id}`, (senal) => getFicha(id, senal));
}

const MAX_IDLE = 3;

function ahorroDatos(): boolean {
  try {
    return !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  } catch {
    return false;
  }
}

/** Precarga unas pocas fichas cuando el navegador está libre; se puede cancelar antes de que salgan. */
export function precargarFichasEnIdle(semillas: readonly SemillaFicha[]): () => void {
  if (typeof window === "undefined" || ahorroDatos()) return () => {};
  const unicas = [...new Map(semillas.filter((s) => s.id).map((s) => [s.id, s])).values()].slice(0, MAX_IDLE);
  if (!unicas.length) return () => {};
  let cancelado = false;
  let idleId: number | undefined;
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const ejecutar = () => {
    if (cancelado) return;
    for (const s of unicas) precargarFicha(s.id, s);
  };
  const ventana = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof ventana.requestIdleCallback === "function") {
    idleId = ventana.requestIdleCallback(ejecutar, { timeout: 2000 });
  } else {
    temporizador = setTimeout(ejecutar, 700);
  }
  return () => {
    cancelado = true;
    if (idleId !== undefined) ventana.cancelIdleCallback?.(idleId);
    if (temporizador !== undefined) clearTimeout(temporizador);
  };
}

/** Para las vecinas: solo trabajan cuando sobra tiempo, y nunca con Ahorro de datos. */
export function useTrasIdle(esperar: boolean): boolean {
  const [listoIdle, setListoIdle] = useState(false);
  useEffect(() => {
    if (!esperar) return;
    if (typeof window === "undefined" || ahorroDatos()) return;
    let cancelado = false;
    const hacer = () => { if (!cancelado) setListoIdle(true); };
    const ventana = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | undefined;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    if (typeof ventana.requestIdleCallback === "function") {
      idleId = ventana.requestIdleCallback(hacer, { timeout: 1500 });
    } else {
      temporizador = setTimeout(hacer, 700);
    }
    return () => {
      cancelado = true;
      if (idleId !== undefined) ventana.cancelIdleCallback?.(idleId);
      if (temporizador !== undefined) clearTimeout(temporizador);
    };
  }, [esperar]);
  return !esperar || listoIdle;
}
