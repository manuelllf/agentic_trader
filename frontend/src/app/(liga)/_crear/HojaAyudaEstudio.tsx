"use client";

import Link from "@/components/Enlace";
import { useTranslations } from "next-intl";
import { Hoja } from "../_ui/Hoja";

const PUNTOS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

type Props = {
  abierta: boolean;
  alCerrar: () => void;
};

/** Hoja de ayuda de Crear y del Estudio con los 9 puntos y enlace a Aprender. */
export function HojaAyudaEstudio({ abierta, alCerrar }: Props) {
  const t = useTranslations();

  return (
    <Hoja abierta={abierta} titulo={t("app_crear_ayuda_titulo")} cancelar={t("app_crear_cancelar")} accion={t("app_crear_listo")} onCerrar={alCerrar}>
      <div className="cr-hoja-pad cr-ayuda-estudio">
        {PUNTOS.map((n) => (
          <div key={n} className="cr-ayuda-punto">
            <h3>{t(`app_crear_ayuda_${n}_t`)}</h3>
            <p>{t(`app_crear_ayuda_${n}_d`)}</p>
          </div>
        ))}
        <Link href="/aprender/crear-tu-estrategia" replace className="cr-enlace cr-ayuda-enlace" onClick={alCerrar}>
          {t("app_crear_ayuda_guia")}
        </Link>
      </div>
    </Hoja>
  );
}
