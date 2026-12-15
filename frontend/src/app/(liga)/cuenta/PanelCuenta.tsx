"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { PLANES_VISIBLES } from "@/lib/liga/planes";
import { correoOculto } from "@/lib/liga/cuenta";
import { useLanguage } from "@/i18n/Provider";
import type { Locale } from "@/i18n/locale";
import { useSesion } from "../_sesion/SesionContext";
import {
  BarraCuenta,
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
import { asistentesMcpHabilitado } from "./asistentes/habilitado";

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

/** Fila Idioma: navega y abre una hoja de acciones, igual que en la app. */
function FilaIdioma({ alAbrir }: { alAbrir: () => void }) {
  const t = useTranslations();
  const { locale, changing } = useLanguage();
  const nombres: Record<Locale, string> = { es: t("account_idioma_es"), en: t("account_idioma_en") };
  return (
    <li>
      <button type="button" className="cu-celda con-ico" disabled={changing} onClick={alAbrir}>
        <Icono glifo="idioma" />
        <span>{t("common_idioma")}</span>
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
  const [hojaIdioma, setHojaIdioma] = useState(false);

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

  return (
    <>
      <BarraCuenta titulo={t("app_cuenta_titulo")} />
      <CuerpoCuenta>
        <ul className="cu-grupo">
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
              <span className="t">
                <b>{yo.alias}</b>
                <small>{correoOculto(email ?? "")}</small>
              </span>
              <Chevron />
            </button>
          </li>
        </ul>
        <Pie>{t("app_cuenta_pie_yo")}</Pie>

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
            <CeldaNav a="plan" icono="plan" texto={plan} valor={sub} />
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
          {asistentesMcpHabilitado() && (
            <CeldaNav a="asistentes" icono="asistentes" texto={t("app_cuenta_asistentes_titulo")} />
          )}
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
              <span>{descargando ? t("account_preparando") : t("account_descargar_datos")}</span>
              <span />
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
    </>
  );
}
