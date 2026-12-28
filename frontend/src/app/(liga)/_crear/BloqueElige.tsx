"use client";

import { useTranslations } from "next-intl";
import type { Catalogo, ReglaElegida } from "@/lib/liga/api";
import { PESO_PREGUNTA, opcionesNEmpresas } from "./cartera";
import { prioridadDe } from "./frase";

type Props = {
  catalogo: Catalogo;
  reglas: ReglaElegida[];
  nEmpresas: number;
  reparto: string;
  maxPorSector: number;
  cadaDia1: "revisar" | "mantener";
  pesos: Record<string, number>;
  alCambiar: (cambios: {
    n_empresas?: number;
    reparto?: string;
    max_por_sector?: number;
    cadaDia1?: "revisar" | "mantener";
    pesos?: Record<string, number>;
  }) => void;
  alAjustarPrioridad: () => void;
};

const PRESETS_FILA = [
  { clave: "equilibrado", texto: "app_crear_elige_ninguna" },
  { clave: "negocio", texto: "app_crear_elige_negocio" },
  { clave: "precio", texto: "app_crear_elige_precio" },
  { clave: "solidez", texto: "app_crear_elige_solidez" },
] as const;

/** Bloque «Elige cómo formar la cartera» con cinco filas en línea y la opción elegida subrayada. */
export function BloqueElige({
  catalogo,
  reglas,
  nEmpresas,
  reparto,
  maxPorSector,
  cadaDia1,
  pesos,
  alCambiar,
  alAjustarPrioridad,
}: Props) {
  const t = useTranslations();

  const opcionesN = opcionesNEmpresas(catalogo.n_empresas, reglas, catalogo.reglas, nEmpresas);
  const opcionesReparto = catalogo.repartos.length > 0 ? catalogo.repartos : ["igual", "nota"];
  const opcionesSector = [...new Set([0, 1, 2, 3, maxPorSector])];
  const prioridad = prioridadDe(pesos);

  return (
    <section className="cr-elige" aria-label={t("app_crear_elige_titulo")}>
      <h2 className="cr-h2">{t("app_crear_elige_titulo")}</h2>

      <FilaOpciones
        etiqueta={t("app_crear_elige_empresas")}
        valor={String(nEmpresas)}
        opciones={opcionesN.map((n) => ({ clave: String(n), texto: String(n) }))}
        alElegir={(v) => alCambiar({ n_empresas: Number(v) })}
      />

      <FilaOpciones
        etiqueta={t("app_crear_elige_peso")}
        valor={reparto}
        opciones={opcionesReparto.map((r) => ({
          clave: r,
          texto: r === "igual" ? t("app_crear_elige_igual") : t("app_crear_elige_nota"),
        }))}
        alElegir={(v) => alCambiar({ reparto: v })}
      />

      <FilaOpciones
        etiqueta={t("app_crear_elige_por_sector")}
        valor={String(maxPorSector)}
        opciones={opcionesSector.map((n) => ({
          clave: String(n),
          texto: n === 0 ? t("app_crear_elige_sin_limite") : String(n),
        }))}
        alElegir={(v) => alCambiar({ max_por_sector: Number(v) })}
      />

      <FilaOpciones
        etiqueta={t("app_crear_elige_cada_mes")}
        valor={cadaDia1}
        opciones={[
          { clave: "revisar", texto: t("app_crear_elige_revisar") },
          { clave: "mantener", texto: t("app_crear_elige_mantener") },
        ]}
        alElegir={(v) => alCambiar({ cadaDia1: v as "revisar" | "mantener" })}
      />

      <FilaOpciones
        etiqueta={t("app_crear_elige_prioridad")}
        valor={prioridad ?? ""}
        opciones={PRESETS_FILA.filter((p) => catalogo.presets[p.clave]).map((p) => ({
          clave: p.clave,
          texto: t(p.texto),
        }))}
        alElegir={(clave) => {
          const preset = catalogo.presets[clave];
          if (preset) alCambiar({ pesos: { ...preset, [PESO_PREGUNTA]: 0 } });
        }}
      />

      <button type="button" className="cr-enlace cr-accion-texto" onClick={alAjustarPrioridad}>
        {t(prioridad ? "app_crear_ajustar_prioridad" : "app_crear_prioridad_medida")}
      </button>
    </section>
  );
}

function FilaOpciones({
  etiqueta,
  valor,
  opciones,
  alElegir,
}: {
  etiqueta: string;
  valor: string;
  opciones: { clave: string; texto: string }[];
  alElegir: (clave: string) => void;
}) {
  return (
    <div className="cr-elige-fila" role="radiogroup" aria-label={etiqueta}>
      <span className="cr-elige-etiqueta">{etiqueta}</span>
      <div className="cr-elige-opciones">
        {opciones.map((o) => {
          const activa = o.clave === valor;
          return (
            <button
              key={o.clave}
              type="button"
              role="radio"
              aria-checked={activa}
              className={`cr-elige-opcion num${activa ? " activa" : ""}${/^\d+$/.test(o.texto) ? " circ" : ""}`}
              onClick={() => alElegir(o.clave)}
            >
              <span>{o.texto}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
