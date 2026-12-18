"use client";

import { useEffect, useState } from "react";
import { buscarUniverso } from "@/lib/liga/api";

// Caché de nombres de empresa ya consultados; el resumen de Seguimiento solo trae tickers.
const nombresTicker = new Map<string, string>();

export function recordarNombre(ticker: string, nombre: string): void {
  if (ticker) nombresTicker.set(ticker.toUpperCase(), nombre.trim() || ticker);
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
          nombresTicker.set(ticker, emp ? (emp.corto?.trim() || emp.nombre?.trim() || emp.ticker) : ticker);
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
