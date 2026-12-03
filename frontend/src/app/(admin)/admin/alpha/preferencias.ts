"use client";

import { useCallback, useSyncExternalStore } from "react";

// Preferencia de este dispositivo: si Hoy enseña tu cartera de IBKR. Sin almacenamiento disponible
// (ventana privada, bloqueo), se enseña y el interruptor sigue funcionando durante la visita.
const CLAVE = "vennett.alphagentic.ibkrEnHoy";

// Lo último elegido en esta visita, para cuando no hay almacenamiento. Vive fuera de React a propósito.
let enVisita: boolean | null = null;
const oyentes = new Set<() => void>();

function leer(): boolean | null {
  try {
    return window.localStorage.getItem(CLAVE) !== "0";
  } catch {
    return enVisita ?? true;
  }
}

function suscribir(avisar: () => void): () => void {
  oyentes.add(avisar);
  window.addEventListener("storage", avisar);
  return () => {
    oyentes.delete(avisar);
    window.removeEventListener("storage", avisar);
  };
}

function avisarATodos(): void {
  oyentes.forEach((avisar) => avisar());
}

/** `null` hasta leer la preferencia: así nadie pide la cartera antes de saber si se quiere ver. */
export function useCarteraEnHoy(): [boolean | null, (visible: boolean) => void] {
  const visible = useSyncExternalStore<boolean | null>(suscribir, leer, () => null);
  const cambiar = useCallback((v: boolean) => {
    enVisita = v;
    try {
      window.localStorage.setItem(CLAVE, v ? "1" : "0");
    } catch {
      // Sin almacenamiento la preferencia dura lo que dura la visita.
    }
    avisarATodos();
  }, []);
  return [visible, cambiar];
}
