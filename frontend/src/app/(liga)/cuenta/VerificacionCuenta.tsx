"use client";

// Verificación en dos pasos con app de códigos (como PantallaDosPasos en la app).

import { useEffect, useRef, useState } from "react";
import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { useBusquedaUrl, useMedia } from "@/lib/navegador";
import { codificarDestino, destinoSeguro, useSupabase } from "@/lib/liga/supabase";
import { useSesion } from "../_sesion/SesionContext";
import { BarraCuenta, CampoCuenta, CuerpoCuenta, Grupo, useNavCuenta } from "./marco";

type Estado =
  | { paso: "cargando" }
  | { paso: "alta"; factorId: string; qr: string; secreto: string; uri: string }
  | { paso: "codigo"; factorId: string }
  | { paso: "hecho" };

const LONGITUD_CODIGO = 6;

export function VerificacionCuenta() {
  const t = useTranslations();
  const sb = useSupabase();
  const { refrescarYo } = useSesion();
  const { modo, avisar } = useNavCuenta();
  const alta = useRef({ cliente: sb, iniciada: false });
  const campoCodigo = useRef<HTMLInputElement>(null);
  const [estado, setEstado] = useState<Estado>({ paso: "cargando" });
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [verQr, setVerQr] = useState(false);
  const [enfocar, setEnfocar] = useState(0);
  const movil = useMedia("(pointer: coarse)");

  useEffect(() => {
    if (enfocar > 0) campoCodigo.current?.focus();
  }, [enfocar]);
  const pedido = new URLSearchParams(useBusquedaUrl()).get("next");
  const next = destinoSeguro(codificarDestino(pedido));
  const destino = pedido ? next : null;
  const idioma = normalizeLocale(useLocale()) ?? "es";

  useEffect(() => {
    if (alta.current.cliente !== sb) alta.current = { cliente: sb, iniciada: false };
    // StrictMode repite el efecto mientras el primer alta sigue en marcha.
    if (!sb || alta.current.iniciada) return;
    alta.current.iniciada = true;
    (async () => {
      const { data: sesion } = await sb.auth.getSession();
      if (!sesion.session) {
        window.location.replace(rutaEnIdioma(`/entrar?next=${encodeURIComponent("/cuenta/verificacion?next=" + next)}`, idioma));
        return;
      }
      const { data: nivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (nivel?.currentLevel === "aal2") {
        setEstado({ paso: "hecho" });
        return;
      }
      const { data: factores } = await sb.auth.mfa.listFactors();
      const activo = factores?.totp[0];
      if (activo) {
        setEstado({ paso: "codigo", factorId: activo.id });
        return;
      }
      // Un alta que se quedó a medias bloquearía la nueva: se retira antes.
      for (const f of factores?.all ?? []) {
        if (f.status === "unverified") await sb.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error: fallo } = await sb.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `Vennett ${crypto.randomUUID()}`,
      });
      if (fallo || !data) {
        setError("account_verificacion_preparar_fallo");
        return;
      }
      setEstado({ paso: "alta", factorId: data.id, qr: data.totp.qr_code, secreto: data.totp.secret, uri: data.totp.uri });
    })();
  }, [sb, next, idioma]);

  const verificar = async () => {
    if (!sb || ocupado || codigo.length !== LONGITUD_CODIGO || (estado.paso !== "alta" && estado.paso !== "codigo")) return;
    setOcupado(true);
    setError("");
    try {
      const { error: fallo } = await sb.auth.mfa.challengeAndVerify({
        factorId: estado.factorId,
        code: codigo.trim(),
      });
      if (fallo) {
        setError("account_codigo_invalido");
        setCodigo("");
        setEnfocar((n) => n + 1);
        return;
      }
      await sb.auth.refreshSession();
      setEstado({ paso: "hecho" });
      avisar(t("account_verif_activada"));
      refrescarYo();
    } finally {
      setOcupado(false);
    }
  };

  const copiar = (secreto: string) => {
    void navigator.clipboard.writeText(secreto);
    avisar(t("account_clave_copiada"));
  };

  const bloqueCodigo = (titulo: string, mostrarApps: boolean) => (
    <div className="cu-bloque">
      <h2 className="cu-h2">{titulo}</h2>
      <CampoCuenta
        inputRef={campoCodigo}
        className={`cu-codigo-app${error === "account_codigo_invalido" ? " mal" : ""}`}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={LONGITUD_CODIGO}
        enterKeyHint="done"
        aria-label={t("account_verif_codigo_cab")}
        disabled={ocupado}
        value={codigo}
        onChange={(e) => {
          setCodigo(e.target.value.replace(/\D/g, "").slice(0, LONGITUD_CODIGO));
          setError("");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void verificar();
          }
        }}
      />
      {error && (
        <p className="cu-error" role="alert">
          {t(error)}
        </p>
      )}
      <button
        type="button"
        className="cu-btn-app"
        disabled={codigo.length !== LONGITUD_CODIGO || ocupado}
        onClick={() => void verificar()}
      >
        {ocupado ? t("account_comprobando") : t("account_verificar")}
      </button>
      {mostrarApps && <p className="cu-mini">{t("app_cuenta_verif_apps")}</p>}
    </div>
  );

  let cuerpo;
  if (sb === null) {
    cuerpo = <p className="cu-mini">{t("auth_cuentas_cerradas")}</p>;
  } else if (estado.paso === "cargando") {
    cuerpo = error ? (
      <p className="cu-error" role="alert">
        {t(error)}
      </p>
    ) : (
      <Grupo>
        {[60, 40].map((ancho) => (
          <li key={ancho}>
            <div className="cu-celda">
              <span className="cu-esq" style={{ width: `${ancho}%` }} />
            </div>
          </li>
        ))}
      </Grupo>
    );
  } else if (estado.paso === "alta") {
    const secreto = estado.secreto.replace(/\s/g, "");
    const secretoFormateado = secreto.replace(/(.{4})(?=.)/g, "$1 ");
    cuerpo = (
      <div className="cu-secciones">
        <div className="cu-bloque">
          <h2 className="cu-h2">{t("app_cuenta_verif_paso1")}</h2>
          {movil ? (
            <>
              <div className="cu-botones">
                <a className="cu-btn-app sec" href={estado.uri}>
                  {t("app_dos_pasos_abrir_app")}
                </a>
                <button type="button" className="cu-btn-app neutro" onClick={() => copiar(secreto)}>
                  {t("app_cuenta_verif_copiar")}
                </button>
              </div>
              <button type="button" className="cu-enlace-app" onClick={() => setVerQr((v) => !v)}>
                {verQr ? t("app_cuenta_verif_ocultar_qr") : t("app_cuenta_verif_ver_qr")}
              </button>
              {verQr && (
                <div className="cu-qr-bloque">
                  <div className="cu-qr-caja">
                    {/* eslint-disable-next-line @next/next/no-img-element -- QR en data URI de Supabase */}
                    <img src={estado.qr} alt={t("account_qr_alt")} />
                  </div>
                  <p className="cu-secreto-app">{secretoFormateado}</p>
                </div>
              )}
            </>
          ) : (
            <div className="cu-qr-bloque">
              <div className="cu-qr-caja">
                {/* eslint-disable-next-line @next/next/no-img-element -- QR en data URI de Supabase */}
                <img src={estado.qr} alt={t("account_qr_alt")} />
              </div>
              <p className="cu-secreto-app">{secretoFormateado}</p>
              <button type="button" className="cu-btn-app neutro" onClick={() => copiar(secreto)}>
                {t("app_cuenta_verif_copiar")}
              </button>
            </div>
          )}
        </div>
        {bloqueCodigo(t("app_cuenta_verif_paso2"), true)}
      </div>
    );
  } else if (estado.paso === "codigo") {
    cuerpo = bloqueCodigo(t("account_verif_codigo_cab"), false);
  } else {
    cuerpo = (
      <div className="cu-bloque">
        <h2 className="cu-h2">{t("account_verif_activada")}</h2>
        <p className="cu-frase">{t("app_cuenta_verif_activa_desc")}</p>
        {modo === "pagina" && destino && destino !== "/cuenta" && (
          <div className="cu-accion-bloque">
            <Link className="cu-btn-app" href={destino}>
              {t("account_seguir")}
            </Link>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <BarraCuenta titulo={t("account_titulo_verificacion")} />
      <CuerpoCuenta>{cuerpo}</CuerpoCuenta>
    </>
  );
}
