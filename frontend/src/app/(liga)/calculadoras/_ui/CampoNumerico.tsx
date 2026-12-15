"use client";

export interface CampoNumericoProps {
  id: string;
  etiqueta: string;
  valor: string;
  onChange: (valor: string) => void;
  unidad: string;
  error?: string;
  aviso?: string;
}

export function CampoNumerico({ id, etiqueta, valor, onChange, unidad, error = "", aviso = "" }: CampoNumericoProps) {
  const mensaje = error || aviso;
  const errorId = `${id}-error`;
  return (
    <div
      className="calc-campo"
      data-error={error ? "true" : "false"}
      data-aviso={!error && aviso ? "true" : "false"}
    >
      <label htmlFor={id}>{etiqueta}</label>
      <div className="calc-entrada">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? "true" : "false"}
          aria-describedby={mensaje ? errorId : undefined}
        />
        <span className="calc-unidad">{unidad}</span>
      </div>
      {mensaje ? (
        <span id={errorId} className="calc-error" role={error ? "alert" : "status"}>
          {mensaje}
        </span>
      ) : null}
    </div>
  );
}
