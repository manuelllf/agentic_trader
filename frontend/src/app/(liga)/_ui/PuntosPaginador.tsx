"use client";

import "./puntos.css";

const MAX_VENTANA = 7;

export type PropsPuntosPaginador = {
  total: number;
  activa: number;
  /** Posición continua al deslizar (0..total-1). Si se omite, coincide con `activa`. */
  progreso?: number;
  etiquetaGrupo: string;
  etiquetaPunto: (indice: number) => string;
  onIr: (indice: number) => void;
  className?: string;
};

/** Calcula la ventana visible de hasta 7 puntos centrada en la página activa. */
export function ventanaPuntos(total: number, activa: number): { inicio: number; fin: number } {
  if (total <= MAX_VENTANA) return { inicio: 0, fin: total };
  const inicio = Math.max(0, Math.min(total - MAX_VENTANA, activa - Math.floor(MAX_VENTANA / 2)));
  return { inicio, fin: inicio + MAX_VENTANA };
}

/** Puntos superiores compartidos por los paginadores móviles (Privadas y Mías). */
export function PuntosPaginador({
  total,
  activa,
  progreso,
  etiquetaGrupo,
  etiquetaPunto,
  onIr,
  className,
}: PropsPuntosPaginador) {
  if (total <= 1) return null;
  const pos = progreso ?? activa;
  const { inicio, fin } = ventanaPuntos(total, Math.round(Math.max(0, Math.min(total - 1, pos))));
  const indices: number[] = [];
  for (let i = inicio; i < fin; i += 1) indices.push(i);

  return (
    <div
      className={className ? `pg-puntos ${className}` : "pg-puntos"}
      role="group"
      aria-label={etiquetaGrupo}
    >
      {indices.map((i) => {
        const peso = Math.max(0, 1 - Math.abs(pos - i));
        const ancho = 6 + 10 * peso;
        const bordeIzq = inicio > 0 && i === inicio;
        const bordeDer = fin < total && i === fin - 1;
        const pequeno = bordeIzq || bordeDer;
        const esActiva = i === activa;
        return (
          <button
            key={i}
            type="button"
            aria-current={esActiva ? "page" : undefined}
            aria-label={etiquetaPunto(i)}
            className={`pg-punto${esActiva ? " activo" : ""}${pequeno ? " peq" : ""}`}
            style={{ width: `${ancho.toFixed(2)}px` }}
            onClick={() => onIr(i)}
          >
            <span
              className="pg-punto-pill"
              aria-hidden="true"
              style={{
                opacity: Number((0.26 + 0.68 * peso).toFixed(3)),
              }}
            />
          </button>
        );
      })}
    </div>
  );
}
