"use client";

import { Fragment, type KeyboardEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale, type Locale } from "@/i18n/locale";
import type { Catalogo, ReglaElegida } from "@/lib/liga/api";
import { fraseRegla } from "./frase";

type Props = {
  reglas: ReglaElegida[];
  catalogo: Catalogo;
  nombres: Record<string, string>;
  alTocarRegla: (indice: number) => void;
  alAnadirRegla: () => void;
};

function nexoFinal(siguiente: string, idioma: Locale): string {
  if (idioma === "en") return " and ";
  return /^(i|hi(?!e))/i.test(siguiente) ? " e " : " y ";
}

function activarConTeclado(e: KeyboardEvent<HTMLSpanElement>, fn: () => void) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fn();
  }
}

/** Manifiesto editable con cada regla subrayada en petróleo y «Añadir regla» al final. */
export function ManifiestoEditable({ reglas, catalogo, nombres, alTocarRegla, alAnadirRegla }: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";

  const frases = reglas.map((r) => {
    const def = catalogo.reglas.find((c) => c.clave === r.clave);
    if (!def) return r.clave;
    return fraseRegla(def, r, catalogo.sectores, nombres, locale);
  });

  // Se usan <span> interactivos para que las reglas largas fluyan en línea sin partir la frase.
  return (
    <p className="cr-mani">
      {t("app_crear_busco_empresas")}{" "}
      {frases.length === 0 ? (
        t("app_crear_de_todo_tipo")
      ) : (
        frases.map((texto, i) => (
          <Fragment key={`${reglas[i]?.clave}-${i}`}>
            {i > 0 ? (i === frases.length - 1 ? nexoFinal(texto, locale) : ", ") : null}
            <span
              role="button"
              tabIndex={0}
              className="cr-mani-regla"
              onClick={() => alTocarRegla(i)}
              onKeyDown={(e) => activarConTeclado(e, () => alTocarRegla(i))}
            >
              {texto}
            </span>
          </Fragment>
        ))
      )}
      {". "}
      <span
        role="button"
        tabIndex={0}
        className="cr-mani-anadir"
        onClick={alAnadirRegla}
        onKeyDown={(e) => activarConTeclado(e, alAnadirRegla)}
      >
        {t("app_crear_anadir_regla")}
      </span>
    </p>
  );
}
