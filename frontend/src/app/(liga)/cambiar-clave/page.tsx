"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import Link from "@/components/Enlace";
import { useState } from "react";
import { useSupabase } from "@/lib/liga/supabase";
import { claveValida } from "@/lib/liga/registro";
import { irAPagina } from "@/lib/navegar";
import { useSesionRequerida } from "../_sesion/SesionContext";
import { Boton, CampoClave } from "../_ui";
import { MarcoAcceso } from "../_ui/MarcoAcceso";

export default function CambiarClave() {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const { estado } = useSesionRequerida("/cambiar-clave");
  const sb = useSupabase();
  const [clave, setClave] = useState("");
  const [repetida, setRepetida] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sb || ocupado || estado !== "dentro") return;
    if (!claveValida(clave)) {
      setError(t("auth_clave_requisitos"));
      return;
    }
    if (clave !== repetida) {
      setError(t("auth_contrasenas_distintas"));
      return;
    }
    setOcupado(true);
    setError("");
    try {
      const { error } = await sb.auth.updateUser({ password: clave });
      if (error) setError(t("auth_cambio_clave_fallo"));
      else irAPagina(rutaEnIdioma("/liga", idioma));
    } catch {
      setError(t("auth_cambio_clave_fallo"));
    } finally {
      setOcupado(false);
    }
  };

  if (estado !== "dentro") return null;
  return (
    <MarcoAcceso modo="tramite" titular={t("auth_nueva_contrasena")}>
      <div className="v3-estado">
        <form className="v3-form" onSubmit={enviar}>
          <div className="v3-campos">
            <CampoClave
              caja
              titulo={t("auth_nueva_contrasena")}
              autoComplete="new-password"
              required
              value={clave}
              onChange={(e) => {
                setClave(e.target.value);
                setError("");
              }}
            />
            <CampoClave
              caja
              titulo={t("auth_confirmar_contrasena")}
              autoComplete="new-password"
              required
              value={repetida}
              onChange={(e) => {
                setRepetida(e.target.value);
                setError("");
              }}
            />
          </div>
          <p className="v3-ayuda">{t("auth_clave_requisitos")}</p>
          {error && (
            <p className="v3-aviso" role="alert">
              {error}
            </p>
          )}
          <Boton
            type="submit"
            variante="principal"
            ancho="completo"
            className="v3-principal"
            disabled={ocupado || !sb || !clave || !repetida}
          >
            {ocupado ? t("auth_guardando") : t("auth_guardar_contrasena")}
          </Boton>
        </form>
        <Link href="/entrar" className="v3-enlace">
          {t("auth_volver_entrar")}
        </Link>
      </div>
    </MarcoAcceso>
  );
}
