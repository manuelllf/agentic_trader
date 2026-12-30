"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { borrarMiCuenta } from "@/lib/liga/cuenta";
import { borrarEnlaceRecuperacion } from "@/lib/liga/enlaceRecuperacion";
import { borrarCalientePrivado } from "@/lib/liga/cache";
import { useSupabase } from "@/lib/liga/supabase";
import { useSesion } from "../_sesion/SesionContext";
import { BarraCuenta, CampoCuenta, CuerpoCuenta, useDescargarDatos } from "./marco";

export function BorrarCuenta() {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const sb = useSupabase();
  const { yo } = useSesion();
  const { descargando, error: errorDescarga, descargar } = useDescargarDatos();
  const [palabra, setPalabra] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clave = t("account_palabra_baja");
  const puede = !ocupado && palabra.trim().toUpperCase() === clave.toUpperCase();

  const borrar = async () => {
    if (!puede || !sb) return;
    setOcupado(true);
    setError(null);
    const fuera = await borrarMiCuenta(palabra.trim());
    if (fuera) {
      setError(fuera);
      setOcupado(false);
      return;
    }
    await sb.auth.signOut();
    borrarCalientePrivado();
    borrarEnlaceRecuperacion();
    window.location.replace(rutaEnIdioma("/", idioma));
  };

  return (
    <>
      <BarraCuenta titulo={t("account_titulo_borrar")} />
      <CuerpoCuenta>
        <div className="cu-secciones cu-borrar">
          <div className="cu-bloque cu-card">
            <h2 className="cu-h2">{t("account_baja_se_borra")}</h2>
            <p className="cu-frase">{t("app_cuenta_borrar_que")}</p>
            {yo?.plan_pago && <p className="cu-frase">{t("account_baja_cancela_suscripcion")}</p>}
          </div>

          <div className="cu-bloque cu-card">
            <h2 className="cu-h2">{t("account_baja_se_queda")}</h2>
            <p className="cu-frase">{t("app_cuenta_borrar_queda")}</p>
          </div>

          <div className="cu-accion-bloque cu-borrar-descarga">
            <button type="button" className="cu-btn-app neutro" disabled={descargando} onClick={() => void descargar()}>
              {descargando ? t("account_preparando") : t("account_baja_descargar_antes")}
            </button>
            {errorDescarga && (
              <p className="cu-error" role="alert">
                {errorDescarga}
              </p>
            )}
          </div>

          <div className="cu-bloque cu-borrar-confirmar">
            <label className="cu-etiqueta-borrar" htmlFor="borrar-confirmar">
              {t("account_baja_confirmar_cab", { palabra: clave })}
            </label>
            <CampoCuenta
              id="borrar-confirmar"
              value={palabra}
              onChange={(e) => {
                setPalabra(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void borrar();
                }
              }}
              placeholder={t("app_cuenta_borrar_ph", { palabra: clave })}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              aria-label={t("account_confirmar_baja", { palabra: clave })}
            />
            {error && (
              <p className="cu-error" role="alert">
                {error}
              </p>
            )}
            <div className="cu-accion-bloque">
              <button type="button" className="cu-btn-app peligro" onClick={() => void borrar()} disabled={!puede}>
                {ocupado ? t("account_borrando") : t("account_borrar_cuenta")}
              </button>
            </div>
            <p className="cu-mini cu-borrar-pie">{t("account_baja_no_deshacer")}</p>
          </div>
        </div>
      </CuerpoCuenta>
    </>
  );
}
