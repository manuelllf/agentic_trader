"use client";

import { useTranslations } from "next-intl";
import type { Catalogo } from "@/lib/liga/api";
import { Hoja } from "../_ui/Hoja";
import { FraseMarcada } from "./FraseMarcada";
import { ListaPropuesta } from "./ListaPropuesta";
import { PasosComprobacion } from "./PasosComprobacion";
import type { PropuestaNormalizada } from "./propuesta";
import type { EstadoPasos } from "./usePropuesta";

type Props = {
  abierta: boolean;
  frase: string;
  catalogo: Catalogo;
  pensando: EstadoPasos | null;
  propuesta: PropuestaNormalizada | null;
  error: string | null;
  alAlternar: (indice: number) => void;
  alSumar: () => void;
  alCerrar: () => void;
};

/** Hoja para añadir reglas con tus palabras dentro del Estudio. */
export function HojaPalabras({
  abierta,
  frase,
  catalogo,
  pensando,
  propuesta,
  error,
  alAlternar,
  alSumar,
  alCerrar,
}: Props) {
  const t = useTranslations();
  const activas = propuesta ? propuesta.items.filter((i) => i.activa) : [];

  return (
    <Hoja
      abierta={abierta}
      titulo={t(propuesta ? "app_crear_te_proponemos" : "app_crear_un_momento")}
      cancelar={t("app_crear_cancelar")} accion={t("app_crear_listo")}
      onCerrar={alCerrar}
    >
      <div className="cr-hoja-pad cr-hoja-palabras">
        {pensando ? (
          <div className="cr-hoja-pensando">
            <FraseMarcada frase={frase} />
            <PasosComprobacion pasos={pensando.pasos} indiceActivo={pensando.indice} itemsVisibles={pensando.visibles} />
          </div>
        ) : error ? (
          <div className="cr-bloque-idea">
            <FraseMarcada frase={frase} />
            <p className="cr-error-inline" role="alert">{error}</p>
          </div>
        ) : propuesta ? (
          <div className="cr-bloque-idea">
            <FraseMarcada frase={frase} fragmentos={activas.map((i) => i.fragmento)} />
            {propuesta.items.length === 0 ? (
              <p className="cr-hoy-vacio">{t("app_crear_sin_reglas_propuestas")}</p>
            ) : (
              <>
                <ListaPropuesta
                  items={propuesta.items}
                  sinAplicar={propuesta.sinAplicar}
                  catalogo={catalogo}
                  alAlternar={alAlternar}
                />
                {activas.length > 0 && (
                  <button type="button" className="cr-boton cr-pastilla" onClick={alSumar}>
                    {t("app_crear_anadir_estrategia")}
                  </button>
                )}
              </>
            )}
          </div>
        ) : null}
      </div>
    </Hoja>
  );
}
