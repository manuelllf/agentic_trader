"use client";

import type { KeyboardEvent } from "react";

// `.opt` de la maqueta (DESIGN.md §6): opción dentro de un `role="radiogroup"` (DESIGN.md §11).
// Se usa suelta, envuelta por quien la use en un `<div role="radiogroup" aria-label="…">`.
// Tabindex rodante como un radio nativo: la marcada es la única con foco (0); sin ninguna
// marcada, la primera. Las flechas las atiende quien envuelve el grupo (onMoverse).
export interface OpcionRadioProps {
  marcada: boolean;
  titulo: string;
  ayuda: string;
  onClick: () => void;
  disabled?: boolean;
  /** Foco rodante explícito del grupo; por defecto, 0 si está marcada y -1 si no. */
  tabIndex?: number;
  onKeyDown?: (evento: KeyboardEvent<HTMLButtonElement>) => void;
}

export function OpcionRadio({
  marcada, titulo, ayuda, onClick, disabled, tabIndex, onKeyDown,
}: OpcionRadioProps) {
  return (
    <button
      type="button"
      className="opt"
      role="radio"
      aria-checked={marcada}
      disabled={disabled}
      tabIndex={tabIndex ?? (marcada ? 0 : -1)}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      <span className="dot" aria-hidden="true" />
      <span>
        <b>{titulo}</b>
        <span>{ayuda}</span>
      </span>
    </button>
  );
}
