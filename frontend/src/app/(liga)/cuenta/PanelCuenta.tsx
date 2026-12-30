"use client";

import { useEffect, useState } from "react";
import type { OAuthGrant } from "@supabase/supabase-js";
import { useLocale, useTranslations } from "next-intl";
import { PLANES_VISIBLES } from "@/lib/liga/planes";
import { correoOculto } from "@/lib/liga/cuenta";
import { useSupabase } from "@/lib/liga/supabase";
import { getGrantsOAuth } from "@/lib/liga/api";
import { useLanguage } from "@/i18n/Provider";
import type { Locale } from "@/i18n/locale";
import { useSesion } from "../_sesion/SesionContext";
import { CabeceraApp } from "../_ui/CabeceraApp";
import {
  CabGrupo,
  CeldaEnlace,
  CeldaNav,
  Chevron,
  CuerpoCuenta,
  Grupo,
  HojaAccionesCuenta,
  Icono,
  Pie,
  useDescargarDatos,
  useNavCuenta,
} from "./marco";
import { usePushDispositivo } from "./usePushDispositivo";
import { FilaComentarios, HojaComentarios } from "./ComentariosCuenta";
import { asistentesMcpHabilitado } from "./asistentes/habilitado";
import {
  EVENTO_CAMBIO_ASISTENTES,
  IconoVennett,
  PROVEEDORES,
  proveedorPorNombre,
} from "./asistentes/proveedores";
import Link from "@/components/Enlace";

/** Una sola fila de Avisos: resumen de push (este dispositivo) y correo; el detalle, dentro. */
function CeldaAvisos({ correo }: { correo: boolean }) {
  const t = useTranslations();
  const { estado } = usePushDispositivo();
  const push = estado === "activo";
  const valor =
    estado === "cargando"
      ? undefined
      : t(
          push && correo
            ? "app_cuenta_avisos_resumen"
            : push
              ? "app_cuenta_avisos_solo_push"
              : correo
                ? "account_avisos_resumen_correo"
                : "account_avisos_resumen_ninguno",
        );
  return <CeldaNav a="avisos" icono="avisos" texto={t("account_avisos")} valor={valor} />;
}

function unirNombres(nombres: string[], locale: string): string {
  if (nombres.length <= 1) return nombres[0] ?? "";
  if (typeof Intl !== "undefined" && "ListFormat" in Intl) {
    return new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(nombres);
  }
  return nombres.join(", ");
}

function useGrantsCuenta(): OAuthGrant[] {
  const sb = useSupabase();
  const [grants, setGrants] = useState<OAuthGrant[]>([]);
  useEffect(() => {
    if (!sb) return;
    let vivo = true;
    const cargar = async () => {
      try {
        const datos = await getGrantsOAuth(sb);
        if (vivo) setGrants(datos);
      } catch {
        // Silencioso en el resumen de cuenta; el detalle gestiona el error.
      }
    };
    void cargar();
    const alCambiar = () => {
      void cargar();
    };
    window.addEventListener(EVENTO_CAMBIO_ASISTENTES, alCambiar);
    return () => {
      vivo = false;
      window.removeEventListener(EVENTO_CAMBIO_ASISTENTES, alCambiar);
    };
  }, [sb]);
  return grants;
}

/** Fila de asistentes de IA bajo el perfil (solo con el flag activo). */
function BloqueAsistentes({ grants }: { grants: OAuthGrant[] }) {
  const t = useTranslations();
  const locale = useLocale();
  const nav = useNavCuenta();
  const nombres: string[] = [];
  for (const grant of grants) {
    const prov = proveedorPorNombre(grant.client?.name);
    const limpio = grant.client?.name?.trim();
    nombres.push(limpio || (prov ? PROVEEDORES[prov].nombre : t("app_cuenta_asistentes_sin_nombre")));
  }
  const valor = grants.length === 0
    ? t("app_cuenta_asistentes_hero_conectar")
    : unirNombres(nombres, locale);
  return (
    <ul className="cu-grupo cu-grupo-asist">
      <li>
        <button
          type="button"
          className="cu-celda con-ico cu-asist-hero"
          aria-current={nav.actual === "asistentes" ? "page" : undefined}
          onClick={() => nav.ir("asistentes")}
        >
          <IconoVennett />
          <span className="cu-txt"><b>{t("app_cuenta_asistentes_titulo")}</b></span>
          <span className="valor">{valor}</span>
          <Chevron />
        </button>
      </li>
    </ul>
  );
}

/** Fila Idioma: abre la hoja de acciones, igual que en la app. */
function FilaIdioma({ alAbrir }: { alAbrir: () => void }) {
  const t = useTranslations();
  const { locale, changing } = useLanguage();
  const nombres: Record<Locale, string> = { es: t("account_idioma_es"), en: t("account_idioma_en") };
  return (
    <li>
      <button type="button" className="cu-celda con-ico" disabled={changing} onClick={alAbrir}>
        <Icono glifo="idioma" />
        <span className="cu-txt"><b>{t("common_idioma")}</b></span>
        <span className="valor">{nombres[locale]}</span>
        <Chevron />
      </button>
    </li>
  );
}

export function PanelCuenta() {
  const t = useTranslations();
  const locale = useLocale();
  const nav = useNavCuenta();
  const { yo, email, cerrarSesion } = useSesion();
  const { locale: idiomaActual, changing, failure, selectLocale } = useLanguage();
  const { descargando, error, descargar } = useDescargarDatos();
  const grants = useGrantsCuenta();
  const [hojaIdioma, setHojaIdioma] = useState(false);
  const [hojaComentarios, setHojaComentarios] = useState(false);

  if (!yo) return null;

  const duracion = yo.plan_pago === "media_temporada" ? "media" : yo.plan_pago;
  const plan =
    yo.plan === "gratis"
      ? t("planes_gratis")
      : duracion
        ? t("planes_pro_titulo", { duracion: t(`planes_${duracion}_nombre`) })
        : t("planes_pro");
  const sub =
    yo.plan === "gratis"
      ? t("account_plan_gratis_sub")
      : yo.plan_pago
        ? t("account_plan_hasta", {
            fecha: yo.plan_pago_hasta
              ? new Date(yo.plan_pago_hasta).toLocaleDateString(locale, { day: "numeric", month: "long" })
              : t("planes_fecha_no_disponible"),
          })
        : t("account_plan_concedido");

  const salir = async () => {
    nav.cerrar();
    await cerrarSesion();
  };

  const hojaIdiomaEl = (
    <HojaAccionesCuenta
      abierta={hojaIdioma}
      titulo={t("common_idioma")}
      onCerrar={() => setHojaIdioma(false)}
      acciones={[
        {
          clave: "es",
          texto: t("account_idioma_es"),
          lang: "es",
          activa: idiomaActual === "es",
          desactivada: changing,
          onElegir: () => void selectLocale("es"),
        },
        {
          clave: "en",
          texto: t("account_idioma_en"),
          lang: "en",
          activa: idiomaActual === "en",
          desactivada: changing,
          onElegir: () => void selectLocale("en"),
        },
      ]}
    />
  );

  if (nav.enLateral) {
    const activo = (p: Parameters<typeof nav.ir>[0]) => nav.actual === p;
    const item = (p: Parameters<typeof nav.ir>[0], icono: Parameters<typeof Icono>[0]["glifo"], texto: string, peligro = false) => (
      <button
        type="button"
        className={`cu-dcitem${peligro ? " peligro" : ""}`}
        aria-current={activo(p) ? "page" : undefined}
        onClick={() => nav.ir(p)}
      >
        <Icono glifo={icono} />
        <span>{texto}</span>
      </button>
    );
    const enlace = (href: string, icono: Parameters<typeof Icono>[0]["glifo"], texto: string) => (
      <Link href={href} prefetch={false} className="cu-dcitem">
        <Icono glifo={icono} />
        <span>{texto}</span>
      </Link>
    );
    const nombres: Record<Locale, string> = { es: t("account_idioma_es"), en: t("account_idioma_en") };
    const planLado = yo.plan === "gratis" ? t("account_side_plan", { plan }) : plan;
    const nAsistentes = grants.length;
    return (
      <div className="cu-side">
        <button
          type="button"
          className="cu-perfil"
          aria-current={activo("nombre") ? "page" : undefined}
          onClick={() => nav.ir("nombre")}
        >
          <span className="cu-mono" aria-hidden="true">{yo.alias.slice(0, 1).toUpperCase()}</span>
          <span className="cu-perfil-txt">
            <b>{yo.alias}</b>
            <small>{correoOculto(email ?? "")}</small>
          </span>
        </button>

        <div className="cu-dgrupo">
          <p className="cu-dgrupo-cab">{t("account_grupo_cuenta")}</p>
          {asistentesMcpHabilitado() && (
            <button
              type="button"
              className="cu-dcitem"
              aria-current={activo("asistentes") ? "page" : undefined}
              onClick={() => nav.ir("asistentes")}
            >
              <Icono glifo="asistentes" />
              <span>{`${t("app_cuenta_asistentes_titulo")}${nAsistentes > 0 ? ` (${nAsistentes})` : ""}`}</span>
            </button>
          )}
          {PLANES_VISIBLES && item("plan", "plan", planLado)}
          {item("verificacion", "dosPasos", t("account_verificacion"))}
          {item("clave", "clave", t("account_clave"))}
          {item("avisos", "avisos", t("account_avisos"))}
          <button type="button" className="cu-dcitem" disabled={changing} onClick={() => setHojaIdioma(true)}>
            <Icono glifo="idioma" />
            <span>{`${t("common_idioma")} (${nombres[idiomaActual]})`}</span>
          </button>
          <button type="button" className="cu-dcitem" disabled={descargando} onClick={() => void descargar()}>
            <Icono glifo="descargar" />
            <span>{descargando ? t("account_preparando") : t("account_descargar_datos")}</span>
          </button>
          {item("borrar", "borrar", t("account_borrar_cuenta"), true)}
        </div>

        <div className="cu-dgrupo">
          <p className="cu-dgrupo-cab">{t("account_grupo_informacion")}</p>
          {enlace("/como-funciona", "metodo", t("app_cuenta_como_funciona"))}
          {enlace("/aprender", "aprender", t("app_cuenta_aprender"))}
          {enlace("/estrategias", "estrategias", t("app_cuenta_estrategias"))}
          {item("legal", "legal", t("account_legal"))}
          <button type="button" className="cu-dcitem" onClick={() => setHojaComentarios(true)}>
            <Icono glifo="bug" />
            <span>{t("account_enviar_comentarios")}</span>
          </button>
        </div>

        <div className="cu-dgrupo">
          <p className="cu-dgrupo-cab">{t("app_cuenta_web_titulo")}</p>
          {enlace("/", "idioma", t("app_cuenta_web_inicio"))}
          {enlace("/blog", "idioma", t("app_cuenta_web_blog"))}
          {enlace("/criptico", "idioma", t("app_cuenta_web_criptico"))}
          <button type="button" className="cu-dcitem" onClick={() => void salir()}>
            <Icono glifo="salir" />
            <span>{t("account_salir")}</span>
          </button>
        </div>
        {failure && (
          <Pie mal alerta>
            {t("common_idioma_error")}
          </Pie>
        )}
        {error && (
          <Pie mal alerta>
            {error}
          </Pie>
        )}
        {hojaIdiomaEl}
        <HojaComentarios abierta={hojaComentarios} onCerrar={() => setHojaComentarios(false)} />
      </div>
    );
  }

  return (
    <>
      <CabeceraApp grande titulo={t("app_cuenta_titulo")} />
      <CuerpoCuenta>
        <ul className="cu-grupo cu-grupo-perfil">
          <li>
            <button
              type="button"
              className="cu-celda cu-yo"
              aria-label={t("account_nombre_aria", { alias: yo.alias })}
              aria-current={nav.actual === "nombre" ? "page" : undefined}
              onClick={() => nav.ir("nombre")}
            >
              <span className="cu-mono" aria-hidden="true">
                {yo.alias.slice(0, 1).toUpperCase()}
              </span>
              <span className="cu-txt">
                <b>{yo.alias}</b>
                <small>{correoOculto(email ?? "")}</small>
              </span>
              <Chevron />
            </button>
          </li>
        </ul>
        {asistentesMcpHabilitado() && <BloqueAsistentes grants={grants} />}

        {yo.admin && (
          <Grupo iconos>
            <CeldaEnlace
              href={yo.aal2 ? "/admin" : "/cuenta/verificacion?next=/admin"}
              icono="panel"
              texto={t("app_base_panel_control")}
            />
          </Grupo>
        )}

        {PLANES_VISIBLES && (
          <Grupo iconos>
            <CeldaNav a="plan" icono="plan" texto={plan} valor={sub} valorDebajo />
          </Grupo>
        )}

        <Grupo iconos>
          <CeldaNav
            a="verificacion"
            icono="dosPasos"
            texto={t("account_verificacion")}
            valor={yo.aal2 ? t("account_activada") : ""}
          />
          <CeldaNav a="clave" icono="clave" texto={t("account_clave")} />
        </Grupo>

        <Grupo iconos>
          <CeldaAvisos correo={Boolean(yo.avisos_correo)} />
          <FilaIdioma alAbrir={() => setHojaIdioma(true)} />
        </Grupo>
        {failure && (
          <Pie mal alerta>
            {t("common_idioma_error")}
          </Pie>
        )}

        <Grupo iconos>
          <li>
            <button
              type="button"
              className="cu-celda con-ico"
              disabled={descargando}
              onClick={() => void descargar()}
            >
              <Icono glifo="descargar" />
              <span className="cu-txt"><b>{descargando ? t("account_preparando") : t("account_descargar_datos")}</b></span>
              <Chevron />
            </button>
          </li>
          <CeldaNav a="borrar" icono="borrar" peligro texto={t("account_borrar_cuenta")} />
        </Grupo>
        {error && (
          <Pie mal alerta>
            {error}
          </Pie>
        )}

        <Grupo iconos>
          <CeldaEnlace href="/como-funciona" icono="metodo" texto={t("app_cuenta_como_funciona")} />
          <CeldaEnlace href="/aprender" icono="aprender" texto={t("app_cuenta_aprender")} />
          <CeldaEnlace href="/estrategias" icono="estrategias" texto={t("app_cuenta_estrategias")} />
          <CeldaNav a="legal" icono="legal" texto={t("account_legal")} />
          <FilaComentarios onAbrir={() => setHojaComentarios(true)} />
        </Grupo>

        <CabGrupo>{t("app_cuenta_web_titulo")}</CabGrupo>
        <Grupo>
          <CeldaEnlace href="/" texto={t("app_cuenta_web_inicio")} />
          <CeldaEnlace href="/blog" texto={t("app_cuenta_web_blog")} />
          <CeldaEnlace href="/criptico" texto={t("app_cuenta_web_criptico")} />
        </Grupo>

        <Grupo>
          <li>
            <button type="button" className="cu-celda accion centrada" onClick={() => void salir()}>
              <span>{t("account_salir")}</span>
            </button>
          </li>
        </Grupo>
      </CuerpoCuenta>

      {hojaIdiomaEl}
      <HojaComentarios abierta={hojaComentarios} onCerrar={() => setHojaComentarios(false)} />
    </>
  );
}
