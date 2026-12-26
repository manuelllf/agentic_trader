"use client";

// Página del enlace del correo de recuperación (cancelar o seguir la recuperación).
// Abrirla no hace nada: todo pasa al pulsar el botón. El token se lee una vez y se
// quita de la dirección antes de pintar, para que no quede en el historial, los logs
// ni la analítica.

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { irAPagina } from "@/lib/navegar";
import { useSupabase } from "@/lib/liga/supabase";
import { cancelarRecuperacion, ejecutarRecuperacion } from "@/lib/liga/api";
import {
  borrarEnlaceRecuperacion, leerEnlaceRecuperacionDeLaDireccion, leerEnlaceRecuperacionGuardado,
} from "@/lib/liga/enlaceRecuperacion";
import { MarcoAcceso } from "@/app/(liga)/_ui/MarcoAcceso";
import { Boton } from "@/app/(liga)/_ui";

type SesionVista = "cargando" | "fuera" | "aal1" | "aal2";
type Accion = "cancelar" | "ejecutar" | "mal";
type Hecho = "cancelada" | "hecha" | null;

function leerEnlace(): { token: string | null; accion: Accion } {
  if (typeof window === "undefined") return { token: null, accion: "mal" };
  // Lo normal: el script del layout ya guardó el enlace y limpió la dirección al cargar.
  // No se borra al leer: la página puede remontarse (refetch del router) y debe releer lo
  // mismo; se borra al terminar la acción, en actuar().
  const guardado = leerEnlaceRecuperacionGuardado();
  if (guardado) return guardado;
  const deLaDireccion = leerEnlaceRecuperacionDeLaDireccion();
  return deLaDireccion ?? { token: null, accion: "mal" };
}

export default function RecuperarPage() {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const sb = useSupabase();
  const [enlace, setEnlace] = useState<{ token: string | null; accion: Accion }>({ token: null, accion: "mal" });
  const [sesion, setSesion] = useState<SesionVista>("cargando");
  const [hecho, setHecho] = useState<Hecho>(null);
  const [noVale, setNoVale] = useState(false);

  // El enlace se lee solo en el cliente al montar (en el servidor no hay dirección que mirar,
  // y el estado inicial de un componente renderizado en servidor no se repite al hidratar):
  // leerlo y quitar el token de la dirección antes de pintar otra cosa.
  // El doble montaje en desarrollo repetiría el efecto y el enlace ya se habría consumido:
  // la primera lectura queda en la ref de esta instancia y manda en la segunda pasada.
  const leidoRef = useRef<{ token: string | null; accion: Accion } | null>(null);

  useEffect(() => {
    if (!leidoRef.current?.token) leidoRef.current = leerEnlace();
    const leido = leidoRef.current;
    setEnlace(leido);
    setNoVale(leido.accion === "mal" || !leido.token);
    // Solo al montar: leerEnlace solo se consume una vez (ver leidoRef).
  }, []);
  const [fallo, setFallo] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  // Sin cliente de Supabase no hay sesión que esperar.
  if (sb === null && sesion === "cargando") setSesion("fuera");

  useEffect(() => {
    if (!sb) return;
    let vivo = true;
    void (async () => {
      try {
        const { data } = await sb.auth.getSession();
        if (!vivo) return;
        if (!data.session) {
          setSesion("fuera");
          return;
        }
        const { data: nivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
        if (vivo) setSesion(nivel?.currentLevel === "aal2" ? "aal2" : "aal1");
      } catch {
        // Sin nivel legible, manda el servidor al ejecutar: con sesión se enseña el paso uno.
        if (vivo) setSesion("aal1");
      }
    })();
    return () => { vivo = false; };
  }, [sb]);

  const actuar = async () => {
    if (!enlace.token || ocupado) return;
    setOcupado(true);
    setFallo(false);
    try {
      let fin = false;
      if (enlace.accion === "cancelar") {
        const r = await cancelarRecuperacion(enlace.token);
        if (r.estado === "ok") { setHecho("cancelada"); fin = true; }
        else setFallo(true);
      } else if (enlace.accion === "ejecutar") {
        const r = await ejecutarRecuperacion(enlace.token);
        if (r.estado === "ok") { setHecho("hecha"); fin = true; }
        else if (r.estado === "no_valido") { setNoVale(true); fin = true; }
        else setFallo(true);
      }
      // Con el fin a la vista (hecho o ya no vale) el guardado no hace falta; si falló, se reintenta.
      if (fin) borrarEnlaceRecuperacion();
    } finally {
      setOcupado(false);
    }
  };

  const irAEntrar = () => {
    // El token ya quedó en sessionStorage al leer el enlace: entrar lo encuentra al
    // poner la contraseña y vuelve aquí directo, sin token en ninguna dirección.
    irAPagina(rutaEnIdioma("/entrar", idioma));
  };

  const principal = (texto: string, alPulsar: () => void) => (
    <form className="v3-form" onSubmit={(e) => { e.preventDefault(); alPulsar(); }}>
      <Boton type="submit" variante="principal" ancho="completo" className="v3-principal" disabled={ocupado}>
        {ocupado ? t("auth_comprobando") : texto}
      </Boton>
    </form>
  );

  let cuerpo: React.ReactNode;
  if (sesion === "cargando") {
    cuerpo = (
      <form className="v3-form" noValidate>
        <Boton type="submit" variante="principal" ancho="completo" className="v3-principal" disabled>
          {t("auth_comprobando")}
        </Boton>
      </form>
    );
  } else if (hecho === "cancelada") {
    cuerpo = (
      <>
        <p className="v3-nota">{t("account_recuperacion_cancelada")}</p>
        {principal(t("account_recuperacion_ir_cuenta"), () => irAPagina(rutaEnIdioma("/cuenta", idioma)))}
      </>
    );
  } else if (hecho === "hecha") {
    cuerpo = (
      <>
        <p className="v3-nota">{t("account_recuperacion_hecha")}</p>
        {principal(t("account_recuperacion_hecha_boton"),
          () => irAPagina(rutaEnIdioma(`/entrar?next=${encodeURIComponent("/cuenta/verificacion")}`, idioma)))}
      </>
    );
  } else if (noVale || sesion === "aal2") {
    cuerpo = (
      <>
        <p className="v3-nota">{t("account_recuperacion_no_valido")}</p>
        {principal(t("account_recuperacion_entrar"), () => irAPagina(rutaEnIdioma("/entrar", idioma)))}
      </>
    );
  } else if (fallo) {
    cuerpo = (
      <>
        <p className="v3-aviso" role="alert">{t("account_recuperacion_error")}</p>
        {principal(t("account_reintentar"), () => void actuar())}
      </>
    );
  } else if (enlace.accion === "cancelar") {
    cuerpo = (
      <>
        <p className="v3-nota">{t("account_recuperacion_cancelar_intro")}</p>
        {principal(t("account_recuperacion_cancelar_boton"), () => void actuar())}
      </>
    );
  } else if (sesion === "fuera") {
    cuerpo = (
      <>
        <p className="v3-nota">{t("account_recuperacion_sigue_intro")}</p>
        {principal(t("account_recuperacion_continuar_boton"), irAEntrar)}
      </>
    );
  } else {
    cuerpo = (
      <>
        <p className="v3-nota">{t("account_recuperacion_sigue_intro")}</p>
        {principal(t("account_recuperacion_entrar_clave_boton"), () => void actuar())}
      </>
    );
  }

  return (
    <MarcoAcceso pestana="entrar" modo="codigo" titular={t("account_recuperacion_titulo")} sinCambio>
      <div className="v3-estado">{cuerpo}</div>
    </MarcoAcceso>
  );
}
