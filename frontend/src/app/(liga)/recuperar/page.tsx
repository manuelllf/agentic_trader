"use client";

import { useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import TurnstileWidget from "@/components/TurnstileWidget";
import { useState } from "react";
import { solicitarCorreo, useAccesoCorreo } from "@/lib/liga/registro";
import { Boton } from "../_ui";
import { MarcoAcceso } from "../_ui/MarcoAcceso";

export default function Recuperar() {
  const t = useTranslations();
  const acceso = useAccesoCorreo();
  const [email, setEmail] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [error, setError] = useState("");
  const [turnstile, setTurnstile] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);
  const captchaPendiente = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()) && !turnstile;

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (ocupado || captchaPendiente || !acceso?.correo_disponible) return;
    setOcupado(true);
    setError("");
    const fallo = await solicitarCorreo("/recuperar", { email, turnstile });
    setTurnstile("");
    setCaptchaReset((value) => value + 1);
    setOcupado(false);
    if (fallo) setError(fallo);
    else setEnviado(true);
  }

  return (
    <MarcoAcceso modo="tramite" titular={t("auth_recuperar_contrasena")}>
      <div className="v3-estado">
        {enviado ? (
          <p className="v3-texto" role="status">
            {t("auth_correo_enviado_generico")}
          </p>
        ) : (
          <form className="v3-form" onSubmit={enviar}>
            <div className="v3-campos">
              <label className="v3-caja">
                <input
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  maxLength={254}
                  required
                  aria-label={t("auth_email_cuenta")}
                  placeholder={t("auth_email_cuenta")}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            </div>
            <TurnstileWidget onToken={setTurnstile} resetKey={captchaReset} />
            {captchaPendiente && (
              <p className="v3-nota" role="status">
                {t("auth_captcha_pendiente")}
              </p>
            )}
            <Boton
              type="submit"
              variante="principal"
              ancho="completo"
              className="v3-principal"
              disabled={ocupado || captchaPendiente || !acceso?.correo_disponible || !email.trim()}
            >
              {ocupado ? t("auth_enviando") : t("auth_enviar_enlace")}
            </Boton>
          </form>
        )}
        {error && (
          <p className="v3-aviso" role="alert">
            {error}
          </p>
        )}
        {acceso && !acceso.correo_disponible && <p className="v3-nota">{t("auth_recuperacion_no_disponible")}</p>}
        <Link href="/entrar" className="v3-enlace">
          {t("auth_volver_entrar")}
        </Link>
      </div>
    </MarcoAcceso>
  );
}
