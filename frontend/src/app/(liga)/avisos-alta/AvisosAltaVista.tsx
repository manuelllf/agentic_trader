"use client";

import { useTranslations } from "next-intl";
import type { PantallaAvisos } from "@/lib/liga/avisos";
import { Boton } from "../_ui/Boton";
import { MarcoAcceso } from "../_ui/MarcoAcceso";
import { Interruptor } from "../cuenta/Interruptor";

type Props = {
  variante: PantallaAvisos;
  ocupado: boolean;
  error: string | null;
  correo: boolean;
  onCorreo: (activo: boolean) => void;
  onActivar: () => void;
  onAhoraNo: () => void;
  onSeguir: () => void;
};

export function AvisosAltaVista({ variante, ocupado, error, correo, onCorreo, onActivar, onAhoraNo, onSeguir }: Props) {
  const t = useTranslations();
  return (
    <MarcoAcceso modo="tramite" titular={t("account_avisos_alta_titulo")}>
      <div className="v3-estado">
        <p className="v3-texto">
          {variante === "avisos" ? t("account_avisos_alta_texto")
            : variante === "ios" ? t("account_avisos_no_disponibles") : t("account_avisos_alta_texto_correo")}
        </p>
        <div className="v3-opcion">
          <div>
            <b>{t("account_avisos_alta_correo")}</b>
            <p className="v3-ayuda">{t("account_avisos_alta_correo_ayuda")}</p>
          </div>
          <Interruptor activo={correo} etiqueta={t("account_avisos_alta_correo")} desactivado={ocupado} onCambio={onCorreo} />
        </div>
        {error && (
          <p className="v3-aviso" role="alert">
            {error}
          </p>
        )}
        {variante === "avisos" ? (
          <>
            <Boton type="button" variante="principal" ancho="completo" className="v3-principal" disabled={ocupado} onClick={onActivar}>
              {t(ocupado ? "account_guardando" : "account_avisos_alta_activar")}
            </Boton>
            <Boton type="button" variante="secundario" ancho="completo" className="v3-secundario" disabled={ocupado} onClick={onAhoraNo}>
              {t("account_avisos_alta_ahora_no")}
            </Boton>
          </>
        ) : (
          <Boton type="button" variante="principal" ancho="completo" className="v3-principal" disabled={ocupado} onClick={onSeguir}>
            {t("account_avisos_alta_continuar")}
          </Boton>
        )}
      </div>
    </MarcoAcceso>
  );
}
