"use client";

// Entrar con la cuenta. Si la cuenta tiene la verificación en dos pasos, se pide el código aquí
// mismo: sin él la sesión se queda en aal1 y las salas no abren.

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import TurnstileWidget from "@/components/TurnstileWidget";
import { useState } from "react";
import { useBusquedaUrl } from "@/lib/navegador";
import { irAPagina } from "@/lib/navegar";
import { GOOGLE_ACTIVO, APPLE_ACTIVO } from "@/lib/liga/proveedores";
import { Boton, CampoClave } from "../_ui";
import { BotonGoogle, Separador } from "../_ui/AccesoProveedor";
import { entrarConAlias, getYo, misEstrategias, solicitarRecuperacion } from "@/lib/liga/api";
import { OpcionRadio } from "../_ui/OpcionRadio";
import {
  desdeFactor, etiquetaMetodo, fechaLarga, subMetodo, type MetodoTotp,
} from "@/lib/liga/metodosVerificacion";
import { leerEnlaceRecuperacionGuardado } from "@/lib/liga/enlaceRecuperacion";
import { urlVueltaAuth } from "@/lib/liga/procedencia";
import { codificarDestino, destinoSeguro, useSupabase } from "@/lib/liga/supabase";
import { Bienvenida, esperarBienvenida } from "../_ui/Bienvenida";
import { MarcoAcceso } from "../_ui/MarcoAcceso";
import { mensajeErrorLogin } from "@/lib/liga/login";
import { solicitarCorreo } from "@/lib/liga/registro";
import { CampoCodigo } from "../_ui/CampoCodigo";

type Paso = "credenciales" | "codigo" | "recuperar" | "enlace";

export default function Entrar() {
  const t = useTranslations();
  const [paso, setPaso] = useState<Paso>("credenciales");
  const [enviado, setEnviado] = useState(false);
  const [email, setEmail] = useState("");
  const [clave, setClave] = useState("");
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState("");
  const [turnstile, setTurnstile] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);
  const captchaPendiente = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()) && !turnstile;
  const [correoSinConfirmar, setCorreoSinConfirmar] = useState(false);
  const [reenviado, setReenviado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [dentro, setDentro] = useState(false);
  const [alias, setAlias] = useState<string | null>();
  const [metodos, setMetodos] = useState<MetodoTotp[]>([]);
  const [metodoElegido, setMetodoElegido] = useState(0);
  const [faseRecuperacion, setFaseRecuperacion] = useState<
    { tipo: "enviada" | "pendiente"; listaEn: string } | { tipo: "admin" } | null
  >(null);
  const [ocupadoRecuperacion, setOcupadoRecuperacion] = useState(false);
  const next = new URLSearchParams(useBusquedaUrl()).get("next");
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const destino = rutaEnIdioma(destinoSeguro(codificarDestino(next)), idioma);
  // Solo un next ya aceptado por destinoSeguro viaja en el reenvío de confirmación.
  const seguro = destinoSeguro(codificarDestino(next));
  const siguiente = next && (seguro !== "/liga" || next === "/liga") ? seguro : null;
  const sb = useSupabase();

  const entrarProveedor = async (provider: "google" | "apple") => {
    if (!sb || ocupado) return;
    setOcupado(true);
    setError("");
    try {
      const { error } = await sb.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: urlVueltaAuth(window.location.origin, destino),
        },
      });
      if (error) setError(t("auth_sin_proveedor"));
    } catch {
      setError(t("auth_sin_proveedor"));
    } finally {
      setOcupado(false);
    }
  };

  const cambiarModo = (modo: Paso) => {
    setPaso(modo);
    setError("");
    setEnviado(false);
    setCorreoSinConfirmar(false);
    setReenviado(false);
  };

  const enviarCorreo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sb || ocupado) return;
    setOcupado(true);
    setError("");
    try {
      if (paso === "recuperar") {
        await sb.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/cambiar-clave")}`,
        });
      } else {
        await sb.auth.signInWithOtp({
          email: email.trim(),
          options: {
            shouldCreateUser: false,
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(destino)}`,
          },
        });
      }
    } catch {
      // La respuesta uniforme evita revelar si el correo tiene cuenta.
    } finally {
      setEnviado(true);
      setOcupado(false);
    }
  };

  const seguir = async () => {
    const saludo = esperarBienvenida();
    setDentro(true);
    getYo().then((yo) => setAlias(yo?.alias ?? null), () => setAlias(null));
    let ruta = destino;
    if (!next) {
      try {
        const estrategias = await misEstrategias();
        if (Array.isArray(estrategias) && estrategias.length === 0) ruta = "/crear";
      } catch {
        // Si no se pueden leer las estrategias, se entra donde siempre.
      }
    }
    await saludo;
    irAPagina(ruta);
  };

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sb || ocupado) return;
    setOcupado(true);
    setError("");
    setCorreoSinConfirmar(false);
    setReenviado(false);
    try {
      let fallo: string | null;
      if (email.includes("@")) {
        const { error: e } = await sb.auth.signInWithPassword({ email: email.trim(), password: clave });
        setCorreoSinConfirmar(e?.code === "email_not_confirmed");
        fallo = mensajeErrorLogin(e, t);
      } else {
        fallo = await entrarConAlias(sb, email, clave);
      }
      if (fallo) {
        setError(fallo);
        return;
      }
      const { data, error: falloNivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (falloNivel) {
        setError(t("system_signin_failed"));
        return;
      }
      // Quien vuelve del correo de «listo» no tiene el móvil perdido: con la contraseña
      // puesta va directo a la página del enlace, sin pedirle el código que no tiene.
      // Solo ese destino: cualquier otro sigue pidiendo el segundo paso como siempre.
      if (leerEnlaceRecuperacionGuardado()?.accion === "ejecutar") {
        irAPagina(rutaEnIdioma("/recuperar-acceso", idioma));
        return;
      }
      if (data?.nextLevel === "aal2" && data.currentLevel !== "aal2") {
        // Los métodos verificados, para elegir cuál comprueba el código. Solo esos:
        // un alta a medias sin verificar nunca se enseña aquí.
        const { data: factores } = await sb.auth.mfa.listFactors();
        setMetodos((factores?.totp ?? []).filter((f) => f.status === "verified").map(desdeFactor));
        setMetodoElegido(0);
        setFaseRecuperacion(null);
        setPaso("codigo");
        return;
      }
      void seguir();
    } catch {
      setError(t("system_signin_failed"));
    } finally {
      setOcupado(false);
    }
  };

  const verificar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sb || ocupado) return;
    setOcupado(true);
    setError("");
    try {
      // El método elegido es el que se comprueba; el último usado no hace falta.
      let factor = metodos[metodoElegido];
      if (!factor) {
        const { data } = await sb.auth.mfa.listFactors();
        factor = (data?.totp ?? []).filter((f) => f.status === "verified").map(desdeFactor)[0];
      }
      if (!factor) {
        setError(t("auth_sin_verificacion"));
        return;
      }
      const { error: fallo } = await sb.auth.mfa.challengeAndVerify({
        factorId: factor.id,
        code: codigo.trim(),
      });
      if (fallo) {
        setError(t("auth_codigo_incorrecto"));
        return;
      }
      void seguir();
    } catch {
      setError(t("system_signin_failed"));
    } finally {
      setOcupado(false);
    }
  };

  const perdido = async () => {
    if (ocupado || ocupadoRecuperacion) return;
    setOcupadoRecuperacion(true);
    setError("");
    try {
      const r = await solicitarRecuperacion();
      if (r.estado === "ok") {
        setFaseRecuperacion({ tipo: "enviada", listaEn: r.listaEn ?? "" });
      } else if (r.estado === "pendiente") {
        setFaseRecuperacion({ tipo: "pendiente", listaEn: r.listaEn });
      } else if (r.estado === "admin") {
        setFaseRecuperacion({ tipo: "admin" });
      } else if (r.estado === "error") {
        setError(r.mensaje || t("auth_recuperacion_error"));
      } else {
        setError(t("auth_recuperacion_error"));
      }
    } finally {
      setOcupadoRecuperacion(false);
    }
  };

  const sociales = GOOGLE_ACTIVO || APPLE_ACTIVO;

  if (dentro) return <Bienvenida alias={alias} />;

  return (
    <MarcoAcceso
      pestana="entrar"
      modo={paso === "codigo" ? "codigo" : "completo"}
      sinCambio={paso === "recuperar" || paso === "enlace"}
    >
      {sb === null ? (
        <p className="v3-nota">{t("auth_cuentas_cerradas")}</p>
      ) : paso === "credenciales" ? (
        <div key={paso} className="v3-estado">
          {GOOGLE_ACTIVO && (
            <BotonGoogle
              texto={t("auth_continuar_google")}
              disabled={ocupado || !sb}
              onClick={() => void entrarProveedor("google")}
            />
          )}
          {APPLE_ACTIVO && (
            <Boton
              variante="secundario"
              ancho="completo"
              className="v3-secundario"
              disabled={ocupado || !sb}
              onClick={() => void entrarProveedor("apple")}
            >
              {t("auth_continuar_apple")}
            </Boton>
          )}
          {sociales && <Separador texto={t("auth_o")} />}
          <form className="v3-form" noValidate onSubmit={entrar}>
            <div className="v3-campos">
              <label className="v3-caja">
                <input
                  type="text"
                  autoFocus
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  aria-label={t("auth_usuario_email")}
                  placeholder={t("auth_usuario_email")}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setCorreoSinConfirmar(false);
                    setReenviado(false);
                  }}
                />
              </label>
              <CampoClave caja autoComplete="current-password" required value={clave} onChange={(e) => setClave(e.target.value)} />
            </div>
            {error && (
              <p className="v3-aviso" role="alert">
                {error}
              </p>
            )}
            {correoSinConfirmar && email.includes("@") && (
              <>
                <div className="v3-seguridad">{t("auth_comprobacion")}</div>
                <TurnstileWidget onToken={setTurnstile} resetKey={captchaReset} />
                {captchaPendiente && (
                  <p className="v3-nota" role="status">
                    {t("auth_captcha_pendiente")}
                  </p>
                )}
                <Boton
                  variante="secundario"
                  ancho="completo"
                  className="v3-secundario v3-tinte"
                  disabled={ocupado || captchaPendiente}
                  onClick={async () => {
                    if (ocupado || captchaPendiente) return;
                    setOcupado(true);
                    setError("");
                    setReenviado(false);
                    const fallo = await solicitarCorreo("/reenviar", {
                      email, turnstile, ...(siguiente ? { destino: siguiente } : {}),
                    });
                    setTurnstile("");
                    setCaptchaReset((value) => value + 1);
                    setOcupado(false);
                    if (fallo) setError(fallo);
                    else setReenviado(true);
                  }}
                >
                  {t("auth_reenviar_confirmacion")}
                </Boton>
              </>
            )}
            {reenviado && (
              <p className="v3-nota" role="status">
                {t("auth_correo_enviado_generico")}
              </p>
            )}
            <Boton
              type="submit"
              variante="principal"
              ancho="completo"
              className="v3-principal"
              disabled={ocupado || !sb || !email.trim() || !clave || correoSinConfirmar}
            >
              {ocupado ? t("auth_entrando") : t("auth_entrar")}
            </Boton>
            <div className="v3-fila">
              <button type="button" className="v3-enlace" disabled={ocupado} onClick={() => cambiarModo("recuperar")}>
                {t("auth_olvide_contrasena")}
              </button>
              <button type="button" className="v3-enlace" disabled={ocupado} onClick={() => cambiarModo("enlace")}>
                {t("auth_enlace_correo")}
              </button>
            </div>
          </form>
        </div>
      ) : paso !== "codigo" ? (
        <div key={paso} className="v3-estado">
          <h2 className="v3-h2">{t(paso === "recuperar" ? "auth_recuperar_contrasena" : "auth_entrar_con_enlace")}</h2>
          <form className="v3-form" noValidate onSubmit={enviarCorreo}>
            <div className="v3-campos">
              <label className="v3-caja">
                <input
                  type="email"
                  autoFocus
                  autoComplete="email"
                  autoCapitalize="none"
                  required
                  aria-label={t("auth_email_cuenta")}
                  placeholder={t("auth_email_cuenta")}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            </div>
            {enviado && (
              <p className="v3-nota" role="status">
                {t("auth_correo_enviado_generico")}
              </p>
            )}
            <Boton
              type="submit"
              variante="principal"
              ancho="completo"
              className="v3-principal"
              disabled={ocupado || !sb || !email.trim()}
            >
              {ocupado ? t("auth_enviando") : t("auth_enviar_enlace")}
            </Boton>
            <div className="v3-fila">
              <button type="button" className="v3-enlace" disabled={ocupado} onClick={() => cambiarModo("credenciales")}>
                {t("auth_volver_entrar")}
              </button>
            </div>
          </form>
        </div>
      ) : faseRecuperacion ? (
        <div key="recuperacion" className="v3-estado">
          {faseRecuperacion.tipo === "enviada" ? (
            <p className="v3-nota">{t("auth_recuperacion_en_curso", { fecha: fechaLarga(faseRecuperacion.listaEn, idioma) })}</p>
          ) : faseRecuperacion.tipo === "pendiente" ? (
            <p className="v3-aviso" role="status">
              {t("auth_recuperacion_pendiente", { fecha: fechaLarga(faseRecuperacion.listaEn, idioma) })}
            </p>
          ) : (
            <p className="v3-aviso" role="alert">{t("auth_recuperacion_admin")}</p>
          )}
          <form className="v3-form" onSubmit={(e) => { e.preventDefault(); setFaseRecuperacion(null); setError(""); }}>
            <Boton type="submit" variante="principal" ancho="completo" className="v3-principal">
              {t("auth_entendido")}
            </Boton>
          </form>
        </div>
      ) : (
        <div key={paso} className="v3-estado">
          <p className="v3-nota">{t("auth_codigo_instrucciones")}</p>
          <form className="v3-form" onSubmit={verificar}>
            {metodos.length > 1 && (
              <div
                className="sg-metodos"
                role="radiogroup"
                aria-label={t("auth_metodo_grupo")}
                onKeyDown={(evento) => {
                  // Como un radio nativo: las flechas mueven foco y elección a la vez.
                  if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(evento.key)) return;
                  if (ocupado || ocupadoRecuperacion || metodos.length < 2) return;
                  evento.preventDefault();
                  const botones = [...evento.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
                  const desde = Math.max(0, botones.indexOf(document.activeElement as HTMLButtonElement));
                  const direccion = evento.key === "ArrowDown" || evento.key === "ArrowRight" ? 1 : -1;
                  const siguiente = (desde + direccion + metodos.length) % metodos.length;
                  setMetodoElegido(siguiente);
                  botones[siguiente]?.focus();
                }}
              >
                {metodos.map((metodo, i) => (
                  <OpcionRadio
                    key={metodo.id}
                    marcada={metodoElegido === i}
                    titulo={etiquetaMetodo(metodo, i, t)}
                    ayuda={subMetodo(metodo, t, idioma)}
                    disabled={ocupado || ocupadoRecuperacion}
                    onClick={() => setMetodoElegido(i)}
                  />
                ))}
              </div>
            )}
            <CampoCodigo value={codigo} onChange={setCodigo} autoFocus disabled={ocupado} />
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
              disabled={ocupado || codigo.length !== 6}
            >
              {ocupado ? t("auth_comprobando") : t("auth_seguir")}
            </Boton>
            <div className="v3-fila">
              <button
                type="button"
                className="v3-enlace"
                disabled={ocupado || ocupadoRecuperacion}
                onClick={() => void perdido()}
              >
                {t("auth_perdi_movil")}
              </button>
            </div>
          </form>
          <p className="v3-nota">{t("auth_codigo_cambia")}</p>
        </div>
      )}
    </MarcoAcceso>
  );
}
