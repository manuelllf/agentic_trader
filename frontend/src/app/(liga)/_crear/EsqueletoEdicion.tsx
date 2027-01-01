"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { BarraPestanas, CabeceraApp } from "../_ui";
import { BarraInferior } from "./BarraInferior";
import { HuecosMuro } from "./MuroEmpresas";
import { IconoInfo } from "./piezas";
import "../liga/ranking.css";
import "./constructor.css";

/** Editar en espera: la misma cabecera, muro y barra del estudio, para que al llegar los datos nada se mueva. */
export function EsqueletoEdicion({ conColor = false }: { conColor?: boolean }) {
  const t = useTranslations();
  const router = useRouter();
  return (
    <main className="scroll lv-pagina cr cr-en-estudio" aria-busy="true" data-luz-escudo={conColor ? "1" : undefined}>
      <CabeceraApp
        className="cr-est-cab"
        sinCampana
        titulo={t("builder_edit_title")}
        volver={{
          etiqueta: t("app_crear_volver"), onClick: () => router.push("/mias"), icono: "cerrar",
          className: "cr-est-cab-btn",
        }}
        derecha={(
          <button type="button" className="cab-icono cr-est-cab-btn" aria-label={t("builder_ayuda_paso_aria")} disabled>
            <IconoInfo />
          </button>
        )}
      />
      <div className="cr-est-rejilla">
        <div className="cr-est-muro-bloque">
          <div className="cr-est-muro-cab">
            <div className="cr-cifra-fila">
              <span className="cr-esq" aria-hidden="true" style={{ width: 92, height: 42, borderRadius: 8 }} />
              <span className="cr-esq" aria-hidden="true" style={{ width: 130, height: 15 }} />
            </div>
            <button type="button" className="cr-boton cr-pastilla cr-est-continuar-esc" disabled>
              {t("app_crear_continuar")}
            </button>
          </div>
          <section className="cr-muro-card"><HuecosMuro /></section>
        </div>
      </div>
      <BarraInferior entran={0} cumplen={null} textoBoton={t("app_crear_continuar")} deshabilitado
        alAbrirCartera={() => undefined} alPulsarBoton={() => undefined} />
      <BarraPestanas />
    </main>
  );
}
