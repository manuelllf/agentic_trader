"use client";

import { useTranslations } from "next-intl";
import type { EmpresaElegida, EmpresaMuro } from "@/lib/liga/api";

type Props = {
  conocidas?: EmpresaMuro[];
  elegidas: EmpresaElegida[];
  alTocar: (empresa: EmpresaMuro) => void;
};

/** Las conocidas de siempre más las que entran: el muro en espera ocupa lo mismo que lleno. */
const CONOCIDAS_MURO = 18;

export function HuecosMuro({ entran = 5 }: { entran?: number }) {
  return (
    <div className="cr-muro-tiles" aria-hidden="true">
      {Array.from({ length: CONOCIDAS_MURO + entran }, (_, i) => <span key={i} className="cr-muro-tile no" />)}
    </div>
  );
}

/** Baldosas del muro de empresas conocidas: entran en petróleo, cumplen claras y el resto apagadas. */
export function MuroEmpresas({ conocidas, elegidas, alTocar }: Props) {
  const t = useTranslations();
  const estadoTxt: Record<EmpresaMuro["estado"], string> = {
    entra: t("app_crear_muro_aria_entra"),
    cumple: t("app_crear_muro_aria_cumple"),
    no: t("app_crear_muro_aria_no"),
  };
  const lista: EmpresaMuro[] = conocidas && conocidas.length > 0
    ? conocidas
    : elegidas.map((e) => ({
        ticker: e.ticker,
        nombre: e.corto ?? e.nombre ?? e.ticker,
        estado: "entra",
      }));

  return (
    <div className="cr-muro-tiles">
      {lista.map((emp) => (
        <button
          key={emp.ticker}
          type="button"
          className={`cr-muro-tile ${emp.estado}`}
          aria-label={`${emp.nombre}, ${estadoTxt[emp.estado]}`}
          onClick={() => alTocar(emp)}
        >
          {emp.nombre}
        </button>
      ))}
    </div>
  );
}
