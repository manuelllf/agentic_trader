"use client";

import { useTranslations } from "next-intl";
import type { PasoComprobacion } from "./propuesta";

const CLAVES_PASO: Record<PasoComprobacion["tipo"], string> = {
  leyendo: "app_crear_paso_leyendo",
  empresas: "app_crear_paso_empresas",
  reglas: "app_crear_paso_reglas",
  repasando: "app_crear_paso_repasando",
  contando: "app_crear_paso_contando",
};

type Props = {
  pasos: PasoComprobacion[];
  indiceActivo: number;
  itemsVisibles: number;
};

/** Lista progresiva de pasos de comprobación al proponer reglas desde la frase. */
export function PasosComprobacion({ pasos, indiceActivo, itemsVisibles }: Props) {
  const t = useTranslations();
  const visibles = pasos.slice(0, indiceActivo + 1);

  return (
    <ul className="cr-pasos" aria-live="polite">
      {visibles.map((paso, idx) => {
        const hecho = idx < indiceActivo;
        const chips = paso.items.slice(0, hecho ? paso.items.length : itemsVisibles);
        return (
          <li key={`${paso.tipo}-${idx}`} className={`cr-paso${hecho ? " hecho" : ""}`}>
            <span className={`cr-paso-circulo${hecho ? " hecho" : " girando"}`} aria-hidden="true">
              {hecho && (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5 12.5 4.5 4.5L19 7.5" />
                </svg>
              )}
            </span>
            <div className="cr-paso-cuerpo">
              <p className="cr-paso-titulo">{t(CLAVES_PASO[paso.tipo])}</p>
              {chips.length > 0 && (
                <div className="cr-paso-chips">
                  {chips.map((nombre, j) => (
                    <span key={`${nombre}-${j}`} className="cr-paso-chip">{nombre}</span>
                  ))}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
