import type { ReactNode } from "react";

export interface ComoSeCalculaProps {
  titulo: string;
  textoVer: string;
  textoOcultar: string;
  parrafos: readonly ReactNode[];
  children?: ReactNode;
}

export function ComoSeCalcula({ titulo, textoVer, textoOcultar, parrafos, children }: ComoSeCalculaProps) {
  return (
    <div className="calc-como-wrap">
      <details className="calc-desplegable">
        <summary>
          <span>{titulo}</span>
          <span className="calc-toggle" aria-hidden="true">
            <span className="calc-toggle-ver">{textoVer}</span>
            <span className="calc-toggle-ocultar">{textoOcultar}</span>
          </span>
        </summary>
        <div className="calc-cuerpo">
          {parrafos.map((p, idx) => (
            <p key={idx}>{p}</p>
          ))}
          {children}
        </div>
      </details>
    </div>
  );
}
