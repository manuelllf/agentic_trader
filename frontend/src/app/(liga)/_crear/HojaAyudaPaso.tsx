"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Hoja } from "../_ui/Hoja";
import { Chevron } from "./piezas";

type PasoAyuda = 0 | 1 | 2 | 3 | 4;

const CLAVES: Record<PasoAyuda, {
  titulo: string;
  lead: string;
  filas: [string, string][];
}> = {
  0: {
    titulo: "builder_ayuda_0_t",
    lead: "builder_ayuda_0_lead",
    filas: [
      ["builder_ayuda_0_r1_t", "builder_ayuda_0_r1_d"],
      ["builder_ayuda_0_r2_t", "builder_ayuda_0_r2_d"],
      ["builder_ayuda_0_r3_t", "builder_ayuda_0_r3_d"],
    ],
  },
  1: {
    titulo: "builder_ayuda_1_t",
    lead: "builder_ayuda_1_lead",
    filas: [
      ["builder_ayuda_1_r1_t", "builder_ayuda_1_r1_d"],
      ["builder_ayuda_1_r2_t", "builder_ayuda_1_r2_d"],
      ["builder_ayuda_1_r3_t", "builder_ayuda_1_r3_d"],
    ],
  },
  2: {
    titulo: "builder_ayuda_2_t",
    lead: "builder_ayuda_2_lead",
    filas: [
      ["builder_ayuda_2_r1_t", "builder_ayuda_2_r1_d"],
      ["builder_ayuda_2_r2_t", "builder_ayuda_2_r2_d"],
      ["builder_ayuda_2_r3_t", "builder_ayuda_2_r3_d"],
    ],
  },
  3: {
    titulo: "builder_ayuda_3_t",
    lead: "builder_ayuda_3_lead",
    filas: [
      ["builder_ayuda_3_r1_t", "builder_ayuda_3_r1_d"],
      ["builder_ayuda_3_r2_t", "builder_ayuda_3_r2_d"],
      ["builder_ayuda_3_r3_t", "builder_ayuda_3_r3_d"],
    ],
  },
  4: {
    titulo: "builder_ayuda_4_t",
    lead: "builder_ayuda_4_lead",
    filas: [
      ["builder_ayuda_4_r1_t", "builder_ayuda_4_r1_d"],
      ["builder_ayuda_4_r2_t", "builder_ayuda_4_r2_d"],
      ["builder_ayuda_4_r3_t", "builder_ayuda_4_r3_d"],
    ],
  },
};

export function HojaAyudaPaso({
  etapa,
  abierta,
  onCerrar,
}: {
  etapa: number;
  abierta: boolean;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  const paso = (etapa >= 0 && etapa <= 4 ? etapa : 0) as PasoAyuda;
  const info = CLAVES[paso];

  return (
    <Hoja abierta={abierta} titulo={t(info.titulo)} accion={t("builder_listo")} onCerrar={onCerrar}>
      <div className="cr-hoja-pad cr-ayuda-paso">
        <p className="cr-ayuda-lead">{t(info.lead)}</p>
        <div className="cr-grupo">
          {info.filas.map(([tk, dk]) => (
            <div className="cr-ayuda-fila" key={tk}>
              <b>{t(tk)}</b>
              <p>{t(dk)}</p>
            </div>
          ))}
        </div>
        <div className="cr-grupo">
          <Link className="cr-celda accion" href="/aprender/crear-tu-estrategia" onClick={onCerrar}>
            <span>{t("builder_ayuda_aprender")}</span>
            <Chevron />
          </Link>
        </div>
      </div>
    </Hoja>
  );
}
