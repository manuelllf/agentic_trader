"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { Catalogo } from "@/lib/liga/api";
import { enLista } from "./frase";
import { PORCENTAJES, cifra, valorRegla } from "./reglaTexto";
import type { PropuestaItem } from "./propuesta";

type Props = {
  items: PropuestaItem[];
  sinAplicar: string[];
  catalogo: Catalogo;
  alAlternar: (indice: number) => void;
};

/** Lista de reglas propuestas con casilla redonda y línea «Sin aplicar». */
export function ListaPropuesta({ items, sinAplicar, catalogo, alAlternar }: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";

  return (
    <div className="cr-prop-lista">
      {items.map((item, idx) => {
        const def = catalogo.reglas.find((r) => r.clave === item.clave);
        const titulo = def?.titulo ?? item.clave;
        // Valor corto a la derecha: el numero con su unidad, o el texto completo de valorRegla para listas y rangos.
        const valorCorto = (): string => {
          if (!def) return "";
          const p0 = def.parametros[0];
          if (!p0 || def.forma === "tamano" || def.forma === "lista" || def.forma === "empresas" || def.forma === "sectores") {
            return valorRegla(def, { clave: item.clave, params: item.params }, catalogo.sectores, t, locale);
          }
          const v = item.params[p0.nombre] ?? p0.defecto;
          if (typeof v !== "number") return valorRegla(def, { clave: item.clave, params: item.params }, catalogo.sectores, t, locale);
          const unidad = def.unidad ? `\u00A0${def.unidad.trim()}` : PORCENTAJES.has(item.clave) ? "\u00A0%" : "";
          return cifra(v, locale) + unidad;
        };
        const valor = valorCorto();
        return (
          <button
            key={`${item.clave}-${idx}`}
            type="button"
            role="checkbox"
            aria-checked={item.activa}
            className={`cr-prop-fila${item.activa ? "" : " apagada"}`}
            onClick={() => alAlternar(idx)}
          >
            <span className="cr-prop-texto">
              <b>{titulo}</b>
              {item.detalle && <small>{item.detalle}</small>}
            </span>
            {valor && <span className="cr-prop-valor num">{valor}</span>}
            <span className={`cr-casilla${item.activa ? " activa" : ""}`} aria-hidden="true">
              {item.activa && (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5 12.5 4.5 4.5L19 7.5" />
                </svg>
              )}
            </span>
          </button>
        );
      })}
      {sinAplicar.length > 0 && items.length > 0 && (
        <p className="cr-prop-sin-aplicar">
          {t("app_crear_sin_aplicar", { lista: enLista(sinAplicar, locale) })}
        </p>
      )}
    </div>
  );
}
