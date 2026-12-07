"use client";

import { useTranslations } from "next-intl";

type Props = {
  valor: string;
  alCambiar: (texto: string) => void;
  placeholder: string;
  textoBoton: string;
  alEnviar: () => void;
  quedan: number | null;
  enEstrategia?: boolean;
  compacta?: boolean;
  ocupado?: boolean;
  id?: string;
};

/** Caja de texto con contador de usos (solo con 10 o menos) y botón pastilla. */
export function CajaPalabras({
  valor,
  alCambiar,
  placeholder,
  textoBoton,
  alEnviar,
  quedan,
  enEstrategia = false,
  compacta = false,
  ocupado = false,
  id,
}: Props) {
  const t = useTranslations();
  const sinUsos = quedan !== null && quedan <= 0;
  const deshabilitado = ocupado || !valor.trim() || sinUsos;
  const mostrarContador = quedan !== null && quedan <= 10;

  return (
    <div className={`cr-caja-palabras${compacta ? " compacta" : ""}`}>
      <textarea
        id={id}
        className={`cr-area ${compacta ? "cr-area-compacta" : "cr-area-grande"}`}
        rows={compacta ? 2 : 4}
        maxLength={300}
        aria-label={placeholder}
        placeholder={placeholder}
        value={valor}
        disabled={ocupado}
        onChange={(e) => alCambiar(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !deshabilitado) {
            e.preventDefault();
            alEnviar();
          }
        }}
      />
      <div className="cr-caja-pie">
        <span className="cr-caja-quedan" role="status">
          {mostrarContador
            ? t(enEstrategia ? "app_crear_quedan_estrategia" : "app_crear_quedan_mes", {
                count: Math.max(0, quedan),
              })
            : ""}
        </span>
        <button
          type="button"
          className="cr-caja-btn"
          disabled={deshabilitado}
          onClick={alEnviar}
        >
          {textoBoton}
        </button>
      </div>
    </div>
  );
}
