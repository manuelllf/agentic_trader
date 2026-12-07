"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  buscarUniverso,
  previsualizarSeleccion,
  type EmpresaBusqueda,
  type EmpresaElegida,
  type RecetaEntrada,
} from "@/lib/liga/api";

type Props = {
  receta: RecetaEntrada;
  elegidas: EmpresaElegida[];
};

/** Buscador «¿Y otra empresa?» al final del Estudio para consultar por qué no entra. */
export function BloqueBuscaEmpresa({ receta, elegidas }: Props) {
  const t = useTranslations();
  const [texto, setTexto] = useState("");
  const [resultados, setResultados] = useState<{ consulta: string; lista: EmpresaBusqueda[] } | null>(null);
  const [motivos, setMotivos] = useState<Record<string, string>>({});
  const [cargandoTicker, setCargandoTicker] = useState<string | null>(null);

  const consulta = texto.trim();

  useEffect(() => {
    if (!consulta) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      void buscarUniverso(consulta, ctrl.signal)
        .then((r) => {
          if (ctrl.signal.aborted) return;
          setResultados({ consulta, lista: typeof r === "string" ? [] : r.slice(0, 4) });
        })
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [consulta]);

  const claveReceta = JSON.stringify({ ...receta, idea: null });

  async function consultar(emp: EmpresaBusqueda) {
    if (elegidas.some((e) => e.ticker === emp.ticker)) return;
    setCargandoTicker(emp.ticker);
    try {
      const r = await previsualizarSeleccion({ ...receta, ticker: emp.ticker });
      const exp = typeof r === "string" ? r : (r.explicacion ?? r.mensaje);
      setMotivos((prev) => ({ ...prev, [`${claveReceta}:${emp.ticker}`]: exp }));
    } finally {
      setCargandoTicker((actual) => (actual === emp.ticker ? null : actual));
    }
  }

  const buscando = consulta.length > 0 && resultados?.consulta !== consulta;
  const lista = consulta.length > 0 && resultados?.consulta === consulta ? resultados.lista : [];

  return (
    <section className="cr-busca" aria-label={t("app_crear_y_otra")}>
      <h2 className="cr-h2">{t("app_crear_y_otra")}</h2>
      <input
        type="search"
        className="cr-busca-campo"
        value={texto}
        maxLength={60}
        autoComplete="off"
        placeholder={t("app_crear_nombre_o_ticker")}
        aria-label={t("app_crear_nombre_o_ticker")}
        onChange={(e) => setTexto(e.target.value)}
      />
      {consulta.length > 0 && (
        buscando ? (
          <p className="cr-busca-estado">{t("common_cargando")}</p>
        ) : lista.length === 0 ? (
          <p className="cr-busca-estado">{t("app_crear_no_encontramos")}</p>
        ) : (
          <ul className="cr-hoy-lista cr-busca-lista">
            {lista.map((emp) => {
              const nombre = emp.corto ?? emp.nombre ?? emp.ticker;
              const yaEntra = elegidas.some((e) => e.ticker === emp.ticker);
              const motivo = motivos[`${claveReceta}:${emp.ticker}`];
              return (
                <li key={emp.ticker} className="cr-busca-item">
                  <button
                    type="button"
                    className="cr-busca-fila"
                    onClick={() => void consultar(emp)}
                  >
                    <span className="cr-hoy-info">
                      <b>{nombre}</b>
                      <small>{yaEntra ? t("app_crear_ya_en_cartera") : (motivo ?? emp.ticker)}</small>
                    </span>
                    {cargandoTicker === emp.ticker && (
                      <span className="cr-mini-spinner" aria-hidden="true" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )
      )}
    </section>
  );
}
