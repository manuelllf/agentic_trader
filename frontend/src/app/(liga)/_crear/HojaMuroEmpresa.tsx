"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { previsualizarSeleccion, type EmpresaMuro, type RecetaEntrada } from "@/lib/liga/api";
import { Hoja } from "../_ui/Hoja";

type Props = {
  empresa: EmpresaMuro | null;
  receta: RecetaEntrada;
  excluida: boolean;
  alRecuperar: (ticker: string) => void;
  alCerrar: () => void;
};

/** Hoja de una empresa del muro que no entra: explica por qué y permite recuperarla si fue quitada. */
export function HojaMuroEmpresa({ empresa, receta, excluida, alRecuperar, alCerrar }: Props) {
  const t = useTranslations();
  const [explicaciones, setExplicaciones] = useState<Record<string, string>>({});

  const claveConsulta = empresa
    ? `${empresa.ticker}:${JSON.stringify(receta.reglas)}:${receta.excluidas.join(",")}`
    : "";
  const necesitaConsulta = Boolean(empresa && receta.reglas.length > 0 && !(claveConsulta in explicaciones));

  useEffect(() => {
    if (!empresa || !necesitaConsulta) return;
    const clave = claveConsulta;
    const ctrl = new AbortController();
    void previsualizarSeleccion({ ...receta, ticker: empresa.ticker }, ctrl.signal)
      .then((r) => {
        if (ctrl.signal.aborted) return;
        const exp = typeof r === "string" ? r : (r.explicacion ?? r.mensaje);
        setExplicaciones((prev) => ({ ...prev, [clave]: exp }));
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setExplicaciones((prev) => ({ ...prev, [clave]: t("builder_preview_refresh_error") }));
        }
      });
    return () => ctrl.abort();
  }, [claveConsulta, empresa, necesitaConsulta, receta, t]);

  const texto = !empresa
    ? null
    : receta.reglas.length === 0
      ? t("app_crear_sin_reglas_pasa")
      : (explicaciones[claveConsulta] ?? null);

  return (
    <Hoja abierta={empresa !== null} titulo={empresa?.nombre ?? ""} cancelar={t("app_crear_cancelar")} accion={t("app_crear_listo")} onCerrar={alCerrar}>
      {empresa && (
        <div className="cr-hoja-pad cr-hoja-muro">
          {texto === null ? (
            <p className="cr-busca-estado">{t("common_cargando")}</p>
          ) : (
            <p className="cr-muro-frase">{texto}</p>
          )}
          {excluida && (
            <button
              type="button"
              className="cr-boton cr-pastilla"
              onClick={() => {
                alRecuperar(empresa.ticker);
                alCerrar();
              }}
            >
              {t("app_crear_recuperar")}
            </button>
          )}
        </div>
      )}
    </Hoja>
  );
}
