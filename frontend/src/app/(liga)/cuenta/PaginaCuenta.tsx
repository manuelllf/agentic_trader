"use client";

// Cuenta como página: en móvil y tablet cada pantalla ocupa la columna; en escritorio, lista y detalle lado a lado.

import { useEffect, useState } from "react";
import Link from "@/components/Enlace";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { useSesion } from "../_sesion/SesionContext";
import { BarraPestanas } from "../_ui/BarraPestanas";
import { ErrorLiga } from "../_ui/ErrorLiga";
import {
  AvisoCuenta,
  BarraCuenta,
  CuerpoCuenta,
  EsqueletoCuenta,
  ProveedorNavCuenta,
  RUTAS,
  TITULOS,
  type NavCuenta,
  type Pantalla,
} from "./marco";
import { PANTALLAS } from "./pantallas";
import { useMedia } from "../_ui/useMedia";
import "../liga/ranking.css";
import "../_ui/grupos.css";
import "./cuenta.css";

export function PaginaCuenta({ pantalla }: { pantalla: Pantalla }) {
  const t = useTranslations();
  const router = useRouter();
  const { estado, yo, yoFallo, refrescarYo } = useSesion();
  const [aviso, setAviso] = useState<string | null>(null);
  const dividida = useMedia("(min-width: 1024px)");

  const idioma = normalizeLocale(useLocale()) ?? "es";
  // Las subrutas de cuenta exigen sesión; la raíz /cuenta enseña el estado sin sesión como la app.
  useEffect(() => {
    if (estado === "fuera" && pantalla !== "inicio") {
      router.replace(rutaEnIdioma(`/entrar?next=${encodeURIComponent(RUTAS[pantalla])}`, idioma));
    }
  }, [estado, pantalla, router, idioma]);

  const vista: Pantalla = dividida && pantalla === "inicio" ? "nombre" : pantalla;
  const navBase: NavCuenta = {
    modo: "pagina",
    hondo: !dividida && vista !== "inicio",
    actual: dividida ? vista : undefined,
    dividida,
    animacion: "",
    ir: (p) => router.push(RUTAS[p]),
    volver: () => {
      if (!dividida) router.push(RUTAS.inicio);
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

  return (
    <main className={`scroll lv-pagina cu-pagina${dividida && yo ? " cu-dividida" : ""}`}>
      <BarraPestanas />
      <ProveedorNavCuenta value={navBase}>
        {yo && dividida ? (
          <div className="cu-dos">
            <aside className="cu-menu-lateral" aria-label={t("app_cuenta_titulo")}>
              <ProveedorNavCuenta value={navLateral}>
                <Menu />
              </ProveedorNavCuenta>
            </aside>
            <div className="cu-detalle">
              <Contenido />
            </div>
          </div>
        ) : yo ? (
          <Contenido />
        ) : (
          <>
            <BarraCuenta titulo={t(TITULOS[pantalla])} />
            <CuerpoCuenta>
              {yoFallo ? (
                <ErrorLiga
                  titulo={t("account_error_cargar")}
                  mensaje={t("account_error_reintentar")}
                  accion={{ texto: t("account_reintentar"), onClick: refrescarYo }}
                />
              ) : (
                <EsqueletoCuenta />
              )}
            </CuerpoCuenta>
          </>
        )}
        <AvisoCuenta texto={aviso} onFin={() => setAviso(null)} />
      </ProveedorNavCuenta>
    </main>
  );
}
