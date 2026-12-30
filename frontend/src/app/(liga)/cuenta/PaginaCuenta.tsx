"use client";

// Cuenta como página: en móvil y tablet cada pantalla ocupa la columna; en escritorio, lista y detalle lado a lado.

import { useEffect, useRef, useState } from "react";
import Link from "@/components/Enlace";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { useSesion } from "../_sesion/SesionContext";
import { BarraPestanas } from "../_ui/BarraPestanas";
import { ErrorLiga } from "../_ui/ErrorLiga";
import { useLlegada } from "../_ui/Esqueleto";
import {
  AvisoCuenta,
  BarraCuenta,
  CuerpoCuenta,
  EsqueletoCuenta,
  EsqueletoCuentaInicio,
  EsqueletoMenuCuenta,
  EsqueletoNombreCuenta,
  ProveedorNavCuenta,
  RUTAS,
  TITULOS,
  type NavCuenta,
  type Pantalla,
} from "./marco";
import { PANTALLAS } from "./pantallas";
import { useMediaResuelta } from "../_ui/useMedia";
import "../liga/ranking.css";
import "../_ui/grupos.css";
import "./cuenta.css";

const CLAVE_SCROLL = "cuenta-scroll";
const CLAVE_VOLVER = "cuenta-volver";

export function PaginaCuenta({ pantalla }: { pantalla: Pantalla }) {
  const t = useTranslations();
  const router = useRouter();
  const { estado, yo, yoFallo, refrescarYo } = useSesion();
  const [aviso, setAviso] = useState<string | null>(null);
  const medida = useMediaResuelta("(min-width: 1024px)");
  const dividida = medida === true;

  const idioma = normalizeLocale(useLocale()) ?? "es";
  // Las subrutas de cuenta exigen sesión; la raíz /cuenta enseña el estado sin sesión como la app.
  useEffect(() => {
    if (estado === "fuera" && pantalla !== "inicio") {
      router.replace(rutaEnIdioma(`/entrar?next=${encodeURIComponent(RUTAS[pantalla])}`, idioma));
    }
  }, [estado, pantalla, router, idioma]);

  // La lista recuerda su posición al volver de una subpantalla; entrar de nuevo abre arriba.
  const reposo = useRef<number | null>(null);
  useEffect(() => {
    let restaurar = false;
    try {
      if (pantalla === "inicio" && sessionStorage.getItem(CLAVE_VOLVER) === "1") {
        sessionStorage.removeItem(CLAVE_VOLVER);
        const y = Number(sessionStorage.getItem(CLAVE_SCROLL) || 0);
        if (y > 0) {
          reposo.current = y;
          restaurar = true;
        }
      }
    } catch {
      // Sin almacenamiento de sesión se abre arriba igual.
    }
    if (!restaurar) window.scrollTo(0, 0);
  }, [pantalla]);

  useEffect(() => {
    if (pantalla !== "inicio" || !yo || reposo.current === null) return;
    const y = reposo.current;
    reposo.current = null;
    requestAnimationFrame(() => {
      window.scrollTo(0, y);
      requestAnimationFrame(() => window.scrollTo(0, y));
    });
  }, [pantalla, yo]);

  useEffect(() => {
    if (pantalla === "inicio") {
      let cuadro = 0;
      const guardar = () => {
        if (cuadro) return;
        cuadro = requestAnimationFrame(() => {
          cuadro = 0;
          try { sessionStorage.setItem(CLAVE_SCROLL, String(Math.round(window.scrollY))); } catch { /* sin almacenamiento */ }
        });
      };
      window.addEventListener("scroll", guardar, { passive: true });
      return () => {
        window.removeEventListener("scroll", guardar);
        if (cuadro) cancelAnimationFrame(cuadro);
      };
    }
    const alVolver = () => {
      try { sessionStorage.setItem(CLAVE_VOLVER, "1"); } catch { /* sin almacenamiento */ }
    };
    window.addEventListener("popstate", alVolver);
    return () => window.removeEventListener("popstate", alVolver);
  }, [pantalla]);

  const vista: Pantalla = dividida && pantalla === "inicio" ? "nombre" : pantalla;
  const navBase: NavCuenta = {
    modo: "pagina",
    hondo: !dividida && vista !== "inicio",
    actual: dividida ? vista : undefined,
    dividida,
    animacion: "",
    ir: (p) => router.push(RUTAS[p]),
    volver: () => {
      if (!dividida) {
        try { sessionStorage.setItem(CLAVE_VOLVER, "1"); } catch { /* sin almacenamiento */ }
        router.push(RUTAS.inicio);
      }
    },
    cerrar: () => {},
    avisar: setAviso,
    marcarCambios: () => {},
  };
  const navLateral: NavCuenta = {
    ...navBase,
    hondo: false,
    enLateral: true,
  };

  const Contenido = PANTALLAS[vista];
  const Menu = PANTALLAS.inicio;
  // Avisos y asistentes cargan en paralelo con el perfil: no esperan a que llegue `yo`.
  const contenidoListo = !!yo || (estado === "dentro" && (vista === "avisos" || vista === "asistentes"));
  const fundeCuenta = useLlegada(!contenidoListo && estado === "dentro");

  if (estado === "fuera" && pantalla !== "inicio") return null;

  if (estado === "fuera") {
    return (
      <main className="scroll lv-pagina cu-pagina">
        <BarraPestanas />
        <ProveedorNavCuenta value={navBase}>
          <BarraCuenta
            titulo={t("app_cuenta_titulo")}
            derecha={
              <Link href="/entrar" className="cu-entrar-cab">
                {t("auth_entrar")}
              </Link>
            }
          />
          <CuerpoCuenta>
            <div className="cu-sin-sesion">
              <div className="cu-vacio">
                <h2>{t("app_cuenta_sin_sesion_t")}</h2>
                <p>{t("app_cuenta_sin_sesion_d")}</p>
              </div>
              <Link href="/entrar" className="cu-btn-app">
                {t("auth_entrar")}
              </Link>
            </div>
          </CuerpoCuenta>
        </ProveedorNavCuenta>
      </main>
    );
  }

  if (medida === null) {
    return (
      <main className={`scroll lv-pagina cu-pagina${pantalla !== "inicio" ? " cu-sub" : ""}`}>
        {pantalla === "inicio" && <BarraPestanas />}
        <ProveedorNavCuenta value={navBase}>
          <CuerpoCuenta>
            <EsqueletoCuenta />
          </CuerpoCuenta>
        </ProveedorNavCuenta>
      </main>
    );
  }

  return (
    <main className={`scroll lv-pagina cu-pagina${vista !== "inicio" ? " cu-sub" : ""}${dividida && yo ? " cu-dividida" : ""}${fundeCuenta ? ` ${fundeCuenta}` : ""}`}>
      {pantalla === "inicio" && <BarraPestanas />}
      <ProveedorNavCuenta value={navBase}>
        {yo && dividida ? (
          <>
            <header className="cu-pagina-cab">
              <h1 className="cu-pagina-titulo">{t("app_cuenta_titulo")}</h1>
            </header>
            <div className="cu-dos">
              <aside className="cu-menu-lateral" aria-label={t("app_cuenta_titulo")}>
                <ProveedorNavCuenta value={navLateral}>
                  <Menu />
                </ProveedorNavCuenta>
              </aside>
              <div className="cu-panel">
                <Contenido />
              </div>
            </div>
          </>
        ) : contenidoListo ? (
          <Contenido />
        ) : yoFallo ? (
          <>
            <BarraCuenta titulo={t(TITULOS[pantalla])} />
            <CuerpoCuenta>
              <ErrorLiga
                titulo={t("account_error_cargar")}
                mensaje={t("account_error_reintentar")}
                accion={{ texto: t("account_reintentar"), onClick: refrescarYo }}
              />
            </CuerpoCuenta>
          </>
        ) : dividida ? (
          <>
            <header className="cu-pagina-cab">
              <h1 className="cu-pagina-titulo">{t("app_cuenta_titulo")}</h1>
            </header>
            <div className="cu-dos">
              <aside className="cu-menu-lateral" aria-hidden="true">
                <EsqueletoMenuCuenta />
              </aside>
              <div className="cu-panel">
                {vista === "nombre" ? <EsqueletoNombreCuenta /> : <EsqueletoCuenta />}
              </div>
            </div>
          </>
        ) : pantalla === "inicio" ? (
          <>
            <BarraCuenta titulo={t("app_cuenta_titulo")} />
            <CuerpoCuenta>
              <EsqueletoCuentaInicio />
            </CuerpoCuenta>
          </>
        ) : (
          <>
            <BarraCuenta titulo={t(TITULOS[pantalla])} />
            <CuerpoCuenta>
              <EsqueletoCuenta />
            </CuerpoCuenta>
          </>
        )}
        <AvisoCuenta texto={aviso} onFin={() => setAviso(null)} />
      </ProveedorNavCuenta>
    </main>
  );
}
