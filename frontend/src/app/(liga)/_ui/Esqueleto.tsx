"use client";

// Piezas compartidas de los esqueletos aprobados: huesos con el tono único de tema
// (ver liga.css) dentro de las cajas reales, para que nada salte al llegar el dato.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

/** Línea de hueso: sustituye a un texto conservando su alto. */
export function HuesoLin({ ancho, alto = 12, radio = 3 }: { ancho: number | string; alto?: number; radio?: number }) {
  return (
    <span aria-hidden="true" className="esq-lin"
      style={{ width: ancho, height: alto, borderRadius: radio }} />
  );
}

/** Bloque de hueso: sustituye a una caja (escudo, cifra, píldora) conservando su tamaño. */
export function HuesoBloque({ ancho, alto, radio = 8 }: { ancho: number | string; alto: number; radio?: number }) {
  return (
    <span aria-hidden="true" className="esq-bloque"
      style={{ width: ancho, height: alto, borderRadius: radio }} />
  );
}

/** Gráfica en espera: alto reservado, una línea suave y dos fechas de hueso; el selector es el real. */
export function GraficaEsqueleto({ alto, selector }: { alto: number; selector?: ReactNode }) {
  return (
    <div className="fi-graf-bloque">
      <div aria-hidden="true">
        <div className="fi-graf" style={{ height: alto }}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ height: alto, width: "100%" }} aria-hidden="true">
            <line x1="1" y1="53" x2="99" y2="47" stroke="var(--esq)" strokeWidth="1.6"
              vectorEffect="non-scaling-stroke" strokeLinecap="round" />
          </svg>
        </div>
        <div className="fi-graf-fechas">
          <span><HuesoLin ancho={64} alto={9} /></span>
          <span><HuesoLin ancho={58} alto={9} /></span>
        </div>
      </div>
      {selector}
    </div>
  );
}

/** Un solo aviso amable de carga para quien escucha, sin nada visible (pantallas que esperan en vacío). */
export function SoloEstadoCarga() {
  const t = useTranslations();
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{t("common_cargando")}</span>
    </div>
  );
}

/** Clase de fundido para el contenido que acaba de llegar sustituyendo a un esqueleto. */
export function useLlegada(cargando: boolean): string {
  const [funde, setFunde] = useState(false);
  const era = useRef(cargando);
  useEffect(() => {
    const antes = era.current;
    era.current = cargando;
    if (antes && !cargando) {
      setFunde(true);
      const temporizador = setTimeout(() => setFunde(false), 240);
      return () => clearTimeout(temporizador);
    }
    return undefined;
  }, [cargando]);
  return funde ? "esq-funde" : "";
}
