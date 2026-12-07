"use client";

import type { EmpresaElegida, EmpresaMuro } from "@/lib/liga/api";

type Props = {
  conocidas?: EmpresaMuro[];
  elegidas: EmpresaElegida[];
  alTocar: (empresa: EmpresaMuro) => void;
};

/** Muro de empresas conocidas que cambian de estado al modificar las reglas. */
export function MuroEmpresas({ conocidas, elegidas, alTocar }: Props) {
  const lista: EmpresaMuro[] = conocidas && conocidas.length > 0
    ? conocidas
    : elegidas.map((e) => ({
        ticker: e.ticker,
        nombre: e.corto ?? e.nombre ?? e.ticker,
        estado: "entra",
      }));

  return (
    <div className="cr-muro">
      <div className="cr-muro-flujo">
        {lista.map((emp) => (
          <button
            key={emp.ticker}
            type="button"
            className={`cr-muro-item ${emp.estado}`}
            onClick={() => alTocar(emp)}
          >
            {emp.nombre}
          </button>
        ))}
      </div>
      <div className="cr-muro-velo" aria-hidden="true" />
    </div>
  );
}
