"use client";

import type { ReactNode } from "react";

export interface BloqueResultadoProps {
  ariaLabel: string;
  children: ReactNode;
  textoExportar?: string;
  onExportar?: () => void;
}

export function BloqueResultado({ ariaLabel, children, textoExportar, onExportar }: BloqueResultadoProps) {
  return (
    <section className="calc-resultado" aria-live="polite" aria-label={ariaLabel}>
      {children}
      {onExportar && textoExportar ? (
        <button className="calc-btn calc-btn-exportar" type="button" onClick={onExportar}>
          {textoExportar}
        </button>
      ) : null}
    </section>
  );
}
