"use client";

import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Aviso, ListaAvisos } from "@/lib/liga/api";
import { porcentaje } from "@vennett/liga-dominio";
import type { Locale } from "@/i18n/locale";
import { cuando, textoAviso } from "./textoAviso";

// Cuatro avisos visibles antes de desplegar el resto, igual que PantallaAvisos en la app.
const VISIBLES = 4;
const CONSULTA_ESCRITORIO = "(min-width: 1024px)";

function suscribirEscritorio(cb: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const medio = window.matchMedia(CONSULTA_ESCRITORIO);
  medio.addEventListener("change", cb);
  return () => medio.removeEventListener("change", cb);
}

function esEscritorioActual(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(CONSULTA_ESCRITORIO).matches;
}

const CHEVRON = (
  <svg
    className="avisos-chev"
    width="8"
    height="14"
    viewBox="0 0 8 14"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M1.5 1.5 6.5 7l-5 5.5" />
  </svg>
);

/** Hoja de avisos: en móvil y tablet calca PantallaAvisos y PantallaAviso; en escritorio muestra lista y detalle lado a lado. */
export function HojaAvisos({
  lista,
  fallo,
  onCerrar,
  botonOrigen,
}: {
  lista: ListaAvisos | undefined;
  fallo: boolean;
  onCerrar: () => void;
  botonOrigen?: HTMLElement | null;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const escritorio = useSyncExternalStore(suscribirEscritorio, esEscritorioActual, () => false);
  const [abierto, setAbierto] = useState(false);
  const [detalle, setDetalle] = useState<Aviso | null>(null);
  const botonCerrar = useRef<HTMLButtonElement>(null);
  const hoja = useRef<HTMLElement>(null);
  // Guardo la última versión de onCerrar para no rehacer el foco en cada pintado.
  const cerrarRef = useRef(onCerrar);
  useLayoutEffect(() => {
    cerrarRef.current = onCerrar;
  });
  const origenRef = useRef(botonOrigen);
  useLayoutEffect(() => {
    origenRef.current = botonOrigen;
  });

  const filas = (lista?.avisos ?? [])
    .map((a) => ({ a, txt: textoAviso(a, t, locale) }))
    .filter((f): f is typeof f & { txt: NonNullable<typeof f.txt> } => f.txt !== null);
  const visibles = abierto ? filas : filas.slice(0, VISIBLES);
  const restantes = filas.length - VISIBLES;
  const cargando = lista === undefined && !fallo;
  const textoDetalle = detalle ? textoAviso(detalle, t, locale) : null;
  const dividida = escritorio && detalle !== null && textoDetalle !== null;

  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    botonCerrar.current?.focus();
    function tecla(e: KeyboardEvent) {
      if (e.key === "Escape") cerrarRef.current();
      if (e.key === "Tab") {
        const botones = hoja.current?.querySelectorAll<HTMLElement>("button, a[href]");
        const primero = botones?.[0];
        const ultimo = botones?.[botones.length - 1];
        if (e.shiftKey && document.activeElement === primero) {
          e.preventDefault();
          ultimo?.focus();
        } else if (!e.shiftKey && document.activeElement === ultimo) {
          e.preventDefault();
          primero?.focus();
        }
      }
    }
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("keydown", tecla);
      document.body.style.overflow = overflow;
      // Con el ratón el botón nunca tuvo el foco (en WebKit ni se enfoca): se devuelve a quien abrió.
      (origenRef.current ?? anterior)?.focus();
    };
  }, []);

  const datos = detalle?.datos ?? {};
  const estrategia = typeof datos.estrategia === "string" ? datos.estrategia : "";
  const rent = datos.rentabilidad == null ? null : porcentaje(Number(datos.rentabilidad), 1, locale);
  const sp = datos.sp == null ? null : porcentaje(Number(datos.sp), 1, locale);
  const puesto = typeof datos.puesto_general === "number" ? datos.puesto_general : null;
  const provisional = datos.provisional === true;
  const mostrarResumen =
    detalle?.tipo === "resumen_semanal" && (Boolean(estrategia) || rent !== null || sp !== null || puesto !== null);

  const ahora = new Date();

  const cabecera =
    detalle && textoDetalle && !dividida ? (
      <>
        <button type="button" className="izq" onClick={() => setDetalle(null)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m15 6-6 6 6 6" />
          </svg>
          {t("app_avisos")}
        </button>
        <span className="titulo">{textoDetalle.titulo}</span>
        <button ref={botonCerrar} type="button" className="der" onClick={() => cerrarRef.current()}>
          {t("app_avisos_listo")}
        </button>
      </>
    ) : (
      <>
        <span aria-hidden="true" />
        <span className="titulo">{t("app_avisos")}</span>
        <button ref={botonCerrar} type="button" className="der" onClick={() => cerrarRef.current()}>
          {t("app_avisos_listo")}
        </button>
      </>
    );

  const ctaDestino =
    textoDetalle?.destino.ir === "clasificacion"
      ? { href: "/liga", texto: t("app_avisos_ver_clasificacion") }
      : textoDetalle?.destino.ir === "cartera" || textoDetalle?.destino.ir === "resumen"
        ? { href: "/mias", texto: t("app_avisos_ver_cartera") }
        : null;

  const vistaDetalle =
    detalle && textoDetalle ? (
      <div className="avisos-detalle">
        {dividida && <h2 className="avisos-detalle-titulo">{textoDetalle.titulo}</h2>}
        <p className="avisos-detalle-frase">{textoDetalle.texto}</p>
        <time className="avisos-detalle-cuando">{cuando(detalle.creado, ahora, locale)}</time>
        {mostrarResumen && (
          <>
            <dl className="hoja-res">
              <div>
                <dt>{t("avisos_hoja_estrategia")}</dt>
                <dd>{estrategia || "-"}</dd>
              </div>
              <div>
                <dt>{t("avisos_hoja_rentabilidad")}</dt>
                <dd className="num">{rent ?? "-"}</dd>
              </div>
              <div>
                <dt>{t("avisos_hoja_sp")}</dt>
                <dd className="num">{sp ?? "-"}</dd>
              </div>
              <div>
                <dt>{t("avisos_hoja_puesto")}</dt>
                <dd className="num">{puesto ?? "-"}</dd>
              </div>
            </dl>
            {provisional && <p className="hoja-res-nota">{t("avisos_hoja_provisional")}</p>}
          </>
        )}
        {ctaDestino && (
          <Link href={ctaDestino.href} className="avisos-cta" onClick={() => cerrarRef.current()}>
            {ctaDestino.texto}
          </Link>
        )}
      </div>
    ) : null;

  const vistaLista = cargando ? (
    <div className="avisos-esqueletos" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="aviso-esqueleto">
          <span />
          <span />
        </div>
      ))}
    </div>
  ) : fallo ? (
    <p className="avisos-vacio-frase">{t("league_error_clasificacion")}</p>
  ) : (
    <>
      {filas.length === 0 ? (
        <p className="avisos-vacio-frase">{t("app_liga_avisos_vacio")}</p>
      ) : (
        <div className="avisos-lista">
          {visibles.map(({ a, txt }) => (
            <button
              key={a.id}
              type="button"
              className={`aviso${a.leido ? "" : " nuevo"}`}
              aria-current={dividida && detalle?.id === a.id ? "true" : undefined}
              onClick={() => setDetalle(a)}
            >
              <span className="aviso-cuerpo">
                <span className="t">{txt.titulo}</span>
                <span className="r">{txt.texto}</span>
                <time>{cuando(a.creado, ahora, locale)}</time>
              </span>
              {CHEVRON}
            </button>
          ))}
          {restantes > 0 && (
            <button
              type="button"
              className="avisos-mas"
              aria-expanded={abierto}
              onClick={() => setAbierto(!abierto)}
            >
              {abierto ? t("app_liga_avisos_ver_menos") : t("app_liga_avisos_ver_mas", { n: restantes })}
            </button>
          )}
        </div>
      )}
      <Link href="/cuenta/avisos" className="avisos-como" onClick={() => cerrarRef.current()}>
        <span>{t("app_liga_avisos_como")}</span>
        {CHEVRON}
      </Link>
    </>
  );

  return (
    <>
      <div className="avisos-velo" onClick={() => cerrarRef.current()} />
      <section
        ref={hoja}
        className={`sheet avisos-hoja${dividida ? " avisos-con-detalle" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={detalle && textoDetalle && !dividida ? textoDetalle.titulo : t("app_avisos")}
      >
        <span className="avisos-asa" aria-hidden="true" />
        <div className="sheet-h avisos-cabecera">{cabecera}</div>
        <div className={`sheet-b${dividida ? " avisos-dividida" : ""}`}>
          {dividida ? (
            <>
              <div className="avisos-lista-col">{vistaLista}</div>
              <div className="avisos-detalle-col">{vistaDetalle}</div>
            </>
          ) : (
            vistaDetalle ?? vistaLista
          )}
        </div>
      </section>
    </>
  );
}
