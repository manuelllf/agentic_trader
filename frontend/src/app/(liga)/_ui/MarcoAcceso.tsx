"use client";

import { useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import type { ReactNode } from "react";
import { AvisoIdioma } from "@/components/AvisoIdioma";
import { SelectorIdioma } from "@/components/SelectorIdioma";
import { useLanguage } from "@/i18n/Provider";
import { useBusquedaUrl } from "@/lib/navegador";
import { Marca } from "./Marca";
import "./acceso-v3.css";
import "./marco-publico.css";

/* Acceso unificado con la app: en móvil y tablet a sangre con halo superior; en escritorio, en una
   tarjeta centrada. Entrar, crear cuenta, código y trámites comparten la misma marca. */
export function MarcoAcceso({
  pestana,
  children,
  modo = "completo",
  titular,
  sinCambio = false,
  volver,
}: {
  pestana?: "entrar" | "crear";
  children: ReactNode;
  modo?: "completo" | "codigo" | "tramite";
  titular?: string;
  // La persona aún no puede entrar hasta confirmar el correo.
  sinCambio?: boolean;
  volver?: { href: string; texto: string };
}) {
  const t = useTranslations();
  const { locale, changing, selectLocale } = useLanguage();
  // El destino pedido sobrevive al cambio entre Entrar y Crear cuenta.
  const next = new URLSearchParams(useBusquedaUrl()).get("next");
  const consulta = next ? `?next=${encodeURIComponent(next)}` : "";
  const sinPestanas = modo !== "completo";
  const claseTitulo = sinPestanas ? "v3-titulo" : "v3-sr";
  return (
    <main className={`acc acc-v3${modo === "tramite" ? " acc-tramite" : ""}`}>
      <header className="v3-cabecera">
        <Link href="/" className="wordmark">
          <Marca />
        </Link>
        {volver && (
          <Link href={volver.href} className="pi-volver" aria-label={volver.texto}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            <span>{volver.texto}</span>
          </Link>
        )}
      </header>
      <div className="acc-centro">
        <h1 id="acc-titular" className={claseTitulo}>
          {sinPestanas ? (titular ?? t("auth_tu_codigo")) : t(pestana === "entrar" ? "auth_entrar" : "auth_crear_cuenta")}
        </h1>
        {!sinPestanas && !sinCambio && (
          <nav className="v3-seg" data-activo={pestana} aria-label={t("auth_pestanas")}>
            <span className="v3-pulgar" aria-hidden="true" />
            <Link href={`/entrar${consulta}`} aria-current={pestana === "entrar" ? "page" : undefined}>
              {t("auth_entrar")}
            </Link>
            <Link href={`/registrar${consulta}`} aria-current={pestana === "crear" ? "page" : undefined}>
              {t("auth_crear_cuenta")}
            </Link>
          </nav>
        )}
        <div className="acc-formulario">{children}</div>
      </div>
      <footer className="acc-pie-pagina v3-pie">
        <nav aria-label={t("auth_legal")}>
          <Link href="/legal/terminos">{t("auth_terminos")}</Link>
          <Link href="/legal/privacidad">{t("auth_privacidad")}</Link>
          <Link href="/legal/cookies">{t("auth_cookies")}</Link>
        </nav>
        <p>{t("auth_pie_papel")}</p>
        <SelectorIdioma actual={locale} etiqueta={t("auth_idioma")} deshabilitado={changing} onElegir={selectLocale} />
        <AvisoIdioma idioma={locale} onElegir={selectLocale} />
      </footer>
    </main>
  );
}
