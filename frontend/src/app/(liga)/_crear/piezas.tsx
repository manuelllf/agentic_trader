"use client";

import { useEffect, type CSSProperties, type InputHTMLAttributes } from "react";

// Piezas del estudio de creación: iconos de trazo propios, deslizador y aviso breve.

export function IconoInfo() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.2" /><path d="M12 11v5.5" /><circle cx="12" cy="7.6" r=".6" fill="currentColor" /></svg>
  );
}

export function IconoAtras() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
  );
}

/** Deslizador propio: el tramo lleno se pinta con `--p` para que ningún navegador ponga el suyo. */
export function Deslizador({ valor, min, max, style, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "min" | "max"> & {
  valor: number; min: number; max: number;
}) {
  const p = max > min ? ((valor - min) / (max - min)) * 100 : 0;
  return <input type="range" className="cr-rango" value={valor} min={min} max={max} {...props}
    style={{ ...style, "--p": `${Math.max(0, Math.min(100, p))}%` } as CSSProperties} />;
}

/** Aviso breve sobre la barra (DESIGN §7): se va solo y, si se puede deshacer, lo ofrece. */
export function AvisoCrear({ texto, onDeshacer, etiquetaDeshacer, onFin, duracion }: {
  texto: string; onDeshacer?: () => void; etiquetaDeshacer?: string; onFin: () => void; duracion?: number;
}) {
  useEffect(() => {
    const t = setTimeout(onFin, duracion ?? (onDeshacer ? 5000 : 3200));
    return () => clearTimeout(t);
  }, [texto, onFin, onDeshacer, duracion]);
  return (
    <div className={onDeshacer ? "cr-toast" : "cr-toast solo"} role="status">
      <span>{texto}</span>
      {onDeshacer && <button type="button" onClick={onDeshacer}>{etiquetaDeshacer}</button>}
    </div>
  );
}
