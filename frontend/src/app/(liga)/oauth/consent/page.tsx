"use client";

import type { OAuthAuthorizationDetails } from "@supabase/supabase-js";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { useEffect, useRef, useState } from "react";
import Link from "@/components/Enlace";
import { useBusquedaUrl } from "@/lib/navegador";
import { guardarPermisoMcp } from "@/lib/liga/api";
import { useSesion } from "../../_sesion/SesionContext";
import { useSupabase } from "@/lib/liga/supabase";
import { Boton } from "../../_ui/Boton";
import { MarcoAcceso } from "../../_ui/MarcoAcceso";
import { IconoVennett, MarcaProveedor, proveedorPorDestino } from "../../cuenta/asistentes/proveedores";
import {
  debePedirCodigo,
  esErrorRed,
  esErrorSesion,
  hostDeRedireccion,
  rutaLoginConRetorno,
  urlRedireccionSegura,
} from "./consent";
import "./consent.css";

type MotivoError = "red" | "invalido" | "redireccion" | "cerrado";

type EstadoCarga =
  | { tipo: "cargando" }
  | { tipo: "listo"; detalles: OAuthAuthorizationDetails }
  | { tipo: "error"; motivo: MotivoError; reintentable: boolean };

function EsqueletoConsentimiento({ etiqueta }: { etiqueta: string }) {
  return (
    <div className="oauth-esq" role="status" aria-live="polite">
      <span className="v3-sr">{etiqueta}</span>
      <div className="oauth-esq-linea" style={{ width: "86%" }} aria-hidden="true" />
      <div className="oauth-esq-grupo" aria-hidden="true">
        <div className="oauth-esq-linea" style={{ width: "92%" }} />
        <div className="oauth-esq-linea" style={{ width: "74%" }} />
      </div>
      <div className="oauth-esq-grupo" aria-hidden="true">
        <div className="oauth-esq-linea" style={{ width: "88%" }} />
        <div className="oauth-esq-linea" style={{ width: "62%" }} />
      </div>
      <div className="oauth-acciones" aria-hidden="true">
        <div className="oauth-esq-boton" />
        <div className="oauth-esq-boton" />
      </div>
    </div>
  );
}

export default function OAuthConsentPage() {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const sb = useSupabase();
  const { yo } = useSesion();
  const busqueda = useBusquedaUrl();
  const authorizationId = new URLSearchParams(busqueda).get("authorization_id")?.trim() ?? "";
  const [estado, setEstado] = useState<EstadoCarga>({ tipo: "cargando" });
  const [permitirBorradores, setPermitirBorradores] = useState(false);
  const [accion, setAccion] = useState<"aprobar" | "denegar" | null>(null);
  const [errorAccion, setErrorAccion] = useState("");
  const [intento, setIntento] = useState(0);
  const enviandoRef = useRef(false);

  useEffect(() => {
    if (!sb || !authorizationId) return;
    let vivo = true;
    void (async () => {
      try {
        const { data: sesionData, error: sesionError } = await sb.auth.getSession();
        if (!vivo) return;
        if (sesionError || !sesionData.session) {
          window.location.replace(rutaLoginConRetorno(authorizationId, idioma));
          return;
        }
        // E4: con factor pendiente, el código va antes que el consentimiento (la vuelta
        // de entrar conserva esta misma dirección con su authorization_id).
        const niveles = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
        if (!vivo) return;
        if (!niveles.error && debePedirCodigo(niveles.data?.currentLevel, niveles.data?.nextLevel)) {
          window.location.replace(rutaLoginConRetorno(authorizationId, idioma));
          return;
        }
        const { data, error } = await sb.auth.oauth.getAuthorizationDetails(authorizationId);
        if (!vivo) return;
        if (error) {
          if (esErrorSesion(error)) {
            window.location.replace(rutaLoginConRetorno(authorizationId, idioma));
            return;
          }
          setEstado({
            tipo: "error",
            motivo: esErrorRed(error) ? "red" : "invalido",
            reintentable: esErrorRed(error),
          });
          return;
        }
        if (!data) {
          setEstado({ tipo: "error", motivo: "invalido", reintentable: false });
          return;
        }
        if ("authorization_id" in data && data.authorization_id) {
          setEstado({ tipo: "listo", detalles: data });
          return;
        }
        const destino = "redirect_url" in data ? urlRedireccionSegura(data.redirect_url) : null;
        if (!destino) {
          setEstado({ tipo: "error", motivo: "redireccion", reintentable: false });
          return;
        }
        window.location.assign(destino);
      } catch {
        if (vivo) setEstado({ tipo: "error", motivo: "red", reintentable: true });
      }
    })();
    return () => {
      vivo = false;
    };
  }, [sb, authorizationId, intento, idioma]);

  const estadoVisible: EstadoCarga =
    sb === undefined
      ? { tipo: "cargando" }
      : sb === null
        ? { tipo: "error", motivo: "cerrado", reintentable: false }
        : !authorizationId
          ? { tipo: "error", motivo: "invalido", reintentable: false }
          : estado;

  async function responder(decision: "aprobar" | "denegar") {
    if (!sb || estadoVisible.tipo !== "listo" || enviandoRef.current) return;
    enviandoRef.current = true;
    setAccion(decision);
    setErrorAccion("");
    const id = estadoVisible.detalles.authorization_id;
    try {
      // Al aprobar se registra siempre el permiso (con `borradores` según la casilla) antes
      // de conceder el acceso: sin la fila no hay marca aal2 que la puerta del servidor
      // pueda comprobar para el token del asistente. Solo bloquea si la sesión va en aal2
      // (con factor, la marca es lo que deja pasar al asistente); sin aal2 no hay marca que
      // poner y un fallo al guardar (red, tope de filas) no debe impedir aprobar, como antes.
      if (decision === "aprobar") {
        const permiso = await guardarPermisoMcp(estadoVisible.detalles.client.id, permitirBorradores);
        if (typeof permiso === "string" && yo?.aal2 === true) {
          setErrorAccion(t("auth_oauth_error_accion"));
          enviandoRef.current = false;
          setAccion(null);
          return;
        }
      }
      // skipBrowserRedirect lets us validate the returned redirect_url before navigating.
      const res =
        decision === "aprobar"
          ? await sb.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
          : await sb.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
      if (res.error) {
        if (esErrorSesion(res.error)) {
          window.location.replace(rutaLoginConRetorno(id, idioma));
          return;
        }
        setErrorAccion(t(esErrorRed(res.error) ? "auth_oauth_error_red" : "auth_oauth_error_accion"));
        enviandoRef.current = false;
        setAccion(null);
        return;
      }
      const destino = urlRedireccionSegura(res.data?.redirect_url);
      if (!destino) {
        setErrorAccion(t("auth_oauth_error_redireccion"));
        enviandoRef.current = false;
        setAccion(null);
        return;
      }
      window.location.assign(destino);
    } catch {
      setErrorAccion(t("auth_oauth_error_red"));
      enviandoRef.current = false;
      setAccion(null);
    }
  }

  function reintentar() {
    setEstado({ tipo: "cargando" });
    setIntento((n) => n + 1);
  }

  // Cada texto con su clave literal: así la comprobación de mensajes por ruta los ve todos.
  function textoError(motivo: MotivoError): string {
    switch (motivo) {
      case "red": return t("auth_oauth_error_red");
      case "redireccion": return t("auth_oauth_error_redireccion");
      case "cerrado": return t("auth_cuentas_cerradas");
      default: return t("auth_oauth_error_invalido");
    }
  }

  const cliente =
    estadoVisible.tipo === "listo" && estadoVisible.detalles.client.name.trim()
      ? estadoVisible.detalles.client.name.trim()
      : t("auth_oauth_cliente_sin_nombre");
  const proveedor = estadoVisible.tipo === "listo" ? proveedorPorDestino(estadoVisible.detalles.redirect_uri) : null;
  const host = estadoVisible.tipo === "listo" ? hostDeRedireccion(estadoVisible.detalles.redirect_uri) : null;

  return (
    <MarcoAcceso modo="tramite" titular={t("auth_oauth_titulo")}>
      {estadoVisible.tipo === "cargando" ? (
        <EsqueletoConsentimiento etiqueta={t("auth_oauth_cargando")} />
      ) : estadoVisible.tipo === "error" ? (
        <div className="v3-estado">
          <p className="v3-aviso" role="alert">
            {textoError(estadoVisible.motivo)}
          </p>
          <div className="oauth-acciones">
            {estadoVisible.reintentable && (
              <Boton variante="principal" ancho="completo" className="v3-principal" onClick={reintentar}>
                {t("auth_oauth_reintentar")}
              </Boton>
            )}
            <Link href="/liga" className={estadoVisible.reintentable ? "v3-secundario" : "v3-principal"}>
              {t("auth_ir_liga")}
            </Link>
          </div>
        </div>
      ) : (
        <div className="v3-estado oauth-cuerpo">
          <div className="oauth-uni" aria-hidden="true">
            <IconoVennett className="oauth-uni-vennett" />
            <span className="oauth-uni-enlace">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
            </span>
            <MarcaProveedor proveedor={proveedor} tam="xl" className="oauth-uni-marca" />
          </div>

          <p className="oauth-resumen">{t("auth_oauth_resumen", { cliente })}</p>

          {host && (
            <ul className="oauth-lista">
              <li className="oauth-fila-dato">
                <span className="oauth-fila-clave">{t("auth_oauth_destino")}</span>
                <span className="oauth-fila-valor">{host}</span>
              </li>
            </ul>
          )}

          <div className="oauth-bloque">
            <p className="oauth-etiqueta">{t("auth_oauth_comparte_titulo")}</p>
            <ul className="oauth-lista">
              <li>{t("auth_oauth_comparte_datos")}</li>
              <li>{t("auth_oauth_solo_lectura")}</li>
            </ul>
          </div>

          <div className="oauth-bloque">
            <label className={`oauth-casilla${accion !== null ? " off" : ""}`}>
              <input
                type="checkbox"
                checked={permitirBorradores}
                disabled={accion !== null}
                aria-describedby="oauth-borradores-ayuda"
                onChange={(e) => setPermitirBorradores(e.target.checked)}
              />
              <span className="oauth-casilla-box" aria-hidden="true">
                <svg
                  viewBox="0 0 14 14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  focusable="false"
                >
                  <path d="M2.5 7.5l3 3 6-6.5" />
                </svg>
              </span>
              <span className="v3-txt">{t("auth_oauth_borradores_label")}</span>
            </label>
            <p className="oauth-casilla-ayuda" id="oauth-borradores-ayuda">
              {t("auth_oauth_borradores_ayuda")}
            </p>
          </div>

          <div className="oauth-bloque">
            <p className="oauth-etiqueta">{t("auth_oauth_no_comparte_titulo")}</p>
            <ul className="oauth-lista">
              <li>{t("auth_oauth_no_comparte_datos")}</li>
            </ul>
          </div>

          <div className="oauth-avisos">
            <p>{t("auth_oauth_aviso_proveedor")}</p>
            <p>
              {t.rich("auth_oauth_aviso_educativo", {
                privacy: (chunks) => <Link href="/legal/privacidad">{chunks}</Link>,
              })}
            </p>
          </div>

          {errorAccion && (
            <p className="v3-aviso" role="alert">
              {errorAccion}
            </p>
          )}

          <div className="oauth-acciones">
            <Boton
              variante="principal"
              ancho="completo"
              className="v3-principal"
              disabled={accion !== null}
              onClick={() => void responder("aprobar")}
            >
              {accion === "aprobar" ? t("auth_oauth_permitiendo") : t("auth_oauth_permitir")}
            </Boton>
            <Boton
              variante="secundario"
              ancho="completo"
              className="v3-secundario"
              disabled={accion !== null}
              onClick={() => void responder("denegar")}
            >
              {accion === "denegar" ? t("auth_oauth_cancelando") : t("auth_oauth_cancelar")}
            </Boton>
          </div>
        </div>
      )}
    </MarcoAcceso>
  );
}
