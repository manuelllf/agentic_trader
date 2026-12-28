"use client";

import { useEffect, useState } from "react";
import { buscarUniverso } from "@/lib/liga/api";

// Caché de nombres de empresa ya consultados; el resumen de Seguimiento solo trae tickers.
const nombresTicker = new Map<string, string>();

const SUFIJOS_LEGALES = /\s*,?\s+(?:inc\.?|incorporated|corp\.?|corporation|co\.?|company|ltd\.?|limited|plc|n\.v\.|s\.a\.|se|ag|l\.p\.|lp|llc)\s*$/i;
const COLA_CLASE = /\s*(?:[-–—]\s*(?:new york registry.*|ny registry.*|american depositary.*|adr|ads|class\s+[a-z0-9]+|common stock.*|ordinary shares?.*)|\(the\))\s*$/i;

/** Limpia sufijos legales y colas de clase cuando el servidor no manda nombre corto. */
export function limpiarNombreEmpresa(nombre: string): string {
  let limpio = nombre.trim().replace(/\s+/g, " ");
  for (let i = 0; i < 3; i += 1) {
    const siguiente = limpio.replace(COLA_CLASE, "").replace(SUFIJOS_LEGALES, "").trim();
    if (siguiente === limpio || siguiente.length < 2) break;
    limpio = siguiente.replace(/[.,-]+$/, "").trim();
  }
  return limpio || nombre.trim();
}

/** Nombre visible corto: prefiere `corto` y si falta limpia el nombre legal. */
export function nombreEmpresaCorto(
  corto: string | null | undefined,
  nombre: string | null | undefined,
  ticker: string,
): string {
  const c = corto?.trim();
  if (c) return c;
  const n = nombre?.trim();
  if (n) return limpiarNombreEmpresa(n);
  return ticker;
}

export function recordarNombre(ticker: string, nombre: string): void {
  if (ticker) nombresTicker.set(ticker.toUpperCase(), nombreEmpresaCorto(null, nombre, ticker));
}

export function nombreRecordado(ticker: string): string | undefined {
  return nombresTicker.get(ticker.toUpperCase());
}

export function useNombresEmpresas(tickers: readonly string[]): Record<string, string> {
  const clave = [...new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean))].sort().join(",");
  const [nombres, setNombres] = useState<Record<string, string>>(() => Object.fromEntries(nombresTicker));

  useEffect(() => {
    const lista = clave ? clave.split(",") : [];
    let vivo = true;
    void (async () => {
      await Promise.resolve();
      if (!vivo) return;
      const faltan = lista.filter((t) => !nombresTicker.has(t));
      for (const ticker of faltan) {
        if (!vivo) return;
        try {
          const r = await buscarUniverso(ticker);
          if (typeof r === "string") break;
          const emp = r.find((e) => e.ticker.toUpperCase() === ticker) ?? r[0];
          nombresTicker.set(ticker, emp ? nombreEmpresaCorto(emp.corto, emp.nombre, ticker) : ticker);
        } catch {
          break;
        }
      }
      if (vivo) setNombres(Object.fromEntries(nombresTicker));
    })();
    return () => { vivo = false; };
  }, [clave]);

  return nombres;
}
