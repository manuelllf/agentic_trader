"use client";

import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { marcarAvisosLeidos, type Aviso, type ListaAvisos } from "@/lib/liga/api";
import { fijar } from "@/lib/liga/cache";
import { Hoja } from "../_ui/Hoja";
import type { Locale } from "@/i18n/locale";
import { cuando, textoAviso } from "./textoAviso";

// Cuatro avisos visibles antes de desplegar el resto, igual que PantallaAvisos en la app.
const VISIBLES = 4;

const CHEVRON = (
  <svg
    className="avisos-chev"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m9 6 6 6-6 6" />
  </svg>
);

/** Hoja de avisos: lista o detalle en la misma hoja, en móvil, tableta y escritorio. */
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
  const [abierto, setAbierto] = useState(false);
  const [detalle, setDetalle] = useState<Aviso | null>(null);
  const marcadoRef = useRef(false);
  const [falloMarca, setFalloMarca] = useState(false);
  // Un aviso se lee al abrirlo: se marcan todos una vez por hoja (es el único endpoint).
  // Si marcar falla no se miente: el aviso sigue sin leer, se avisa sin bloquear y la
  // próxima apertura lo reintenta.
  const abrirAviso = (a: Aviso) => {
    setDetalle(a);
    if (!a.leido && !marcadoRef.current) {
      marcadoRef.current = true;
      void marcarAvisosLeidos()
        .then((r) => {
          if (typeof r === "string") {
            marcadoRef.current = false;
            setFalloMarca(true);
            return;
          }
          fijar("avisos", r);
          setFalloMarca(false);
        })
        .catch(() => {
          marcadoRef.current = false;
          setFalloMarca(true);
        });
    }
  };
  // Guardo la última versión de onCerrar para los enlaces de dentro de la hoja.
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

  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    return () => {
      // Con el ratón el botón nunca tuvo el foco (en WebKit ni se enfoca): se devuelve a quien abrió.
      (origenRef.current ?? anterior)?.focus();
    };
  }, []);

  const ahora = new Date();

  const ctaDestino =
    textoDetalle?.destino.ir === "clasificacion"
      ? { href: textoDetalle.destino.href ?? "/liga?vista=tabla", texto: t("app_avisos_ver_clasificacion") }
      : textoDetalle?.destino.ir === "cartera" || textoDetalle?.destino.ir === "resumen"
        ? { href: textoDetalle.destino.href ?? "/mias", texto: t("app_avisos_ver_cartera") }
        : null;

  const vistaDetalle =
    detalle && textoDetalle ? (
      <div className="avisos-detalle">
        <p className="avisos-detalle-frase">{textoDetalle.texto}</p>
        <time className="avisos-detalle-cuando">{cuando(detalle.creado, ahora, locale)}</time>
        {falloMarca && (
          <p className="hoja-res-nota" role="status">{t("avisos_marcar_fallo")}</p>
        )}
        {ctaDestino && (
          <Link href={ctaDestino.href} replace className="avisos-cta" onClick={() => cerrarRef.current()}>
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
        <>
          <div className="avisos-lista">
            {visibles.map(({ a, txt }) => (
              <button
                key={a.id}
                type="button"
                className={`aviso${a.leido ? "" : " nuevo"}`}
                onClick={() => abrirAviso(a)}
              >
                <span className={`aviso-dot${a.leido ? " leido" : ""}`} aria-hidden="true" />
                <span className="aviso-cuerpo">
                  <b className="t">{txt.titulo}</b>
                  <span className="r">{txt.texto}</span>
                  <time>{cuando(a.creado, ahora, locale)}</time>
                </span>
                {CHEVRON}
              </button>
            ))}
          </div>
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
        </>
      )}
      <div className="avisos-como-grupo">
        <Link href="/cuenta/avisos" replace className="avisos-como" onClick={() => cerrarRef.current()}>
          <span>{t("app_liga_avisos_como")}</span>
          {CHEVRON}
        </Link>
      </div>
    </>
  );

  return (
    <Hoja
      abierta
      titulo={detalle && textoDetalle ? textoDetalle.titulo : t("app_avisos")}
      accion={t("app_avisos_listo")}
      onCerrar={() => cerrarRef.current()}
      atras={detalle && textoDetalle ? { texto: t("app_avisos"), onAtras: () => setDetalle(null) } : undefined}
    >
      <div className="avisos-cuerpo">{vistaDetalle ?? vistaLista}</div>
    </Hoja>
  );
}
