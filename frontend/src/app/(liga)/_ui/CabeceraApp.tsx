import type { ReactNode } from "react";
import { Campana } from "../_avisos/Campana";
import { Sesion } from "../_sesion/Sesion";
import { Marca } from "./Marca";

export type VolverCabecera = {
  etiqueta: string;
  onClick: () => void;
  icono?: "atras" | "cerrar";
  texto?: string;
  className?: string;
  desactivado?: boolean;
};

const ICONO_ATRAS = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </svg>
);

const ICONO_CERRAR = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

// Cabecera compartida por todas las pantallas con sesión: en reposo limpia y al bajar una cápsula
// flotante de cristal (16 px a los lados, 48 px de alto). Escritorio y páginas públicas no cambian.
export function CabeceraApp({
  titulo,
  anio,
  tituloBarra,
  cifraBarra,
  cifraBarraTono,
  izquierda,
  derecha,
  volver,
  sinCampana = false,
  comoTitulo = "h1",
  grande = false,
  className,
  classDerecha,
}: {
  titulo?: string;
  anio?: number;
  tituloBarra?: string;
  cifraBarra?: string | null;
  cifraBarraTono?: "bien" | "mal" | "neutro";
  izquierda?: ReactNode;
  derecha?: ReactNode;
  volver?: VolverCabecera;
  sinCampana?: boolean;
  comoTitulo?: "h1" | "p";
  grande?: boolean;
  className?: string;
  classDerecha?: string;
}) {
  const Titulo = comoTitulo;
  const extra = className ? ` ${className}` : "";
  const extraDer = classDerecha ? ` ${classDerecha}` : "";
  if (anio !== undefined) {
    return (
      <header className={`cab cab-sello${extra}`}>
        <span className="cab-velo" aria-hidden="true" />
        <span className="cab-capsula-fondo" aria-hidden="true" />
        <Sesion />
        <span className="sello"><Marca className="marca" /><i aria-hidden="true" /><b className="num">{anio}</b></span>
        {tituloBarra && <span className="titulo-barra" aria-hidden="true">{tituloBarra}</span>}
        {cifraBarra && (
          <span className={`cab-cifra num${cifraBarraTono ? ` ${cifraBarraTono}` : ""}`}>{cifraBarra}</span>
        )}
        <Campana variante="cabecera" />
      </header>
    );
  }
  const ladoIzq = volver ? (
    <button
      type="button"
      className={volver.className ? `cab-volver ${volver.className}` : "cab-volver"}
      aria-label={volver.etiqueta}
      disabled={volver.desactivado}
      onClick={volver.onClick}
    >
      {volver.icono === "cerrar" ? ICONO_CERRAR : ICONO_ATRAS}
      {volver.texto ? <span className="cab-volver-txt">{volver.texto}</span> : null}
    </button>
  ) : (
    izquierda ?? <Sesion />
  );
  const claseCab = `cab centrada${grande ? " grande" : ""}${volver ? " interior" : ""}${extra}`;
  return (
    <header className={claseCab}>
      <span className="cab-velo" aria-hidden="true" />
      <span className="cab-capsula-fondo" aria-hidden="true" />
      {ladoIzq}
      <Titulo className="cab-titulo">{titulo}</Titulo>
      {grande && titulo ? <span className="cab-titulo-capsula" aria-hidden="true">{titulo}</span> : null}
      <div className={`cab-der${extraDer}`}>{derecha}{!sinCampana && <Campana variante="cabecera" />}</div>
    </header>
  );
}
