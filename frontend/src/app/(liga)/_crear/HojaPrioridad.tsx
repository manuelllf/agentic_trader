"use client";

import { useTranslations } from "next-intl";
import type { Catalogo } from "@/lib/liga/api";
import { Hoja } from "../_ui/Hoja";
import { SegmentoLiga } from "../liga/SegmentoLiga";
import { PESO_PREGUNTA, porcentajes } from "./cartera";
import { prioridadDe } from "./frase";
import { Deslizador } from "./piezas";

const NOTAS: Record<string, { titulo: string; ayuda: string }> = {
  negocio: { titulo: "app_crear_nota_negocio", ayuda: "app_crear_nota_negocio_d" },
  precio: { titulo: "builder_valuation", ayuda: "builder_valuation_help" },
  deuda: { titulo: "builder_financial_strength", ayuda: "builder_financial_strength_help" },
  pronto: { titulo: "builder_near_term_catalyst", ayuda: "builder_near_term_catalyst_help" },
};

const PRESETS = [
  { clave: "equilibrado", texto: "app_crear_elige_ninguna" },
  { clave: "negocio", texto: "app_crear_elige_negocio" },
  { clave: "precio", texto: "app_crear_elige_precio" },
  { clave: "solidez", texto: "app_crear_elige_solidez" },
] as const;

type Props = {
  abierta: boolean;
  catalogo: Catalogo;
  pesos: Record<string, number>;
  alCambiar: (pesos: Record<string, number>) => void;
  alCerrar: () => void;
};

/** Hoja «Prioridad» con presets y los cuatro deslizadores de peso. */
export function HojaPrioridad({ abierta, catalogo, pesos, alCambiar, alCerrar }: Props) {
  const t = useTranslations();
  const claves = catalogo.pesos.claves.filter((k) => k !== PESO_PREGUNTA);
  const total = claves.reduce((s, k) => s + (pesos[k] ?? 0), 0);
  const pcts = porcentajes(claves, pesos);
  const maximo = catalogo.pesos.maximo ?? 50;
  const paso = catalogo.pesos.paso ?? 5;
  const prioridad = prioridadDe(pesos);

  return (
    <Hoja abierta={abierta} titulo={t("app_crear_elige_prioridad")} cancelar={t("app_crear_cancelar")} accion={t("app_crear_listo")} onCerrar={alCerrar}>
      <div className="cr-hoja-pad cr-hoja-prioridad">
        <p className="cr-hoja-regla-sub">{t("builder_criterios_bajada")}</p>

        <SegmentoLiga
          className="cr-seg-estudio"
          etiquetaGrupo={t("app_crear_elige_prioridad")}
          valor={prioridad}
          opciones={PRESETS.filter((p) => catalogo.presets[p.clave]).map((p) => ({
            valor: p.clave,
            etiqueta: t(p.texto),
          }))}
          onChange={(clave) => {
            const preset = catalogo.presets[clave];
            if (preset) alCambiar({ ...preset, [PESO_PREGUNTA]: 0 });
          }}
        />

        {claves.map((k, i) => {
          const nota = NOTAS[k];
          const titulo = nota ? t(nota.titulo) : (catalogo.pesos.etiquetas[k] ?? k);
          return (
            <div key={k} className="cr-prio-fila">
              <div className="cr-prio-cab">
                <label htmlFor={`cr-peso-${k}`}>{titulo}</label>
                <span className="num">{pcts[i] ?? 0} %</span>
              </div>
              {nota && <p className="cr-mini">{t(nota.ayuda)}</p>}
              <Deslizador
                id={`cr-peso-${k}`}
                aria-label={titulo}
                min={0}
                max={maximo}
                step={paso}
                valor={pesos[k] ?? 0}
                onChange={(e) => alCambiar({ ...pesos, [k]: Number(e.target.value), [PESO_PREGUNTA]: 0 })}
              />
            </div>
          );
        })}

        {total === 0 && (
          <p role="alert" className="cr-error-inline">{t("builder_weight_zero_help")}</p>
        )}
      </div>
    </Hoja>
  );
}
