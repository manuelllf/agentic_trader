"use client";

// Cabecera de la ficha como la app: botón atrás circular, título al bajar y cápsula de acciones sin tres puntos.

import { useState } from "react";
import Link from "@/components/Enlace";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { leerVolver } from "@/lib/liga/volver";
import { useMontado } from "@/lib/montado";

type Props = {
  nombre: string;
  idEstrategia: string;
  esDueno: boolean;
  puedeCopiar: boolean;
  ocupado: boolean;
  onCopiar: () => void;
  onReportar: () => void;
  onCompartir?: () => void;
  /** Mientras carga la ficha: solo el botón de volver. */
  sinAcciones?: boolean;
};

const ICONO_COMPARTIR = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3v12" />
    <path d="M7.5 7.5 12 3l4.5 4.5" />
    <path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
  </svg>
);

const ICONO_EDITAR = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
    <path d="m13.5 6.5 4 4" />
  </svg>
);

const ICONO_COPIAR = (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
    <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
  </svg>
);

const ICONO_REPORTAR = (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5.5 21V4.5M5.5 4.5h11l-2.5 4 2.5 4h-11" />
  </svg>
);

export function CabeceraFicha({
  nombre,
  idEstrategia,
  esDueno,
  puedeCopiar,
  ocupado,
  onCopiar,
  onReportar,
  onCompartir,
  sinAcciones = false,
}: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [volver, setVolver] = useState<{ texto: string; ruta: string } | null>(null);

  // sessionStorage solo existe en el navegador: la vuelta se lee ya montado, una vez por ficha.
  const montado = useMontado();
  const [leidaDe, setLeidaDe] = useState<string | null>(null);
  if (montado && leidaDe !== idEstrategia) {
    setLeidaDe(idEstrategia);
    setVolver(leerVolver(idEstrategia));
  }

  const destino = volver?.texto ?? t("ficha_volver_liga");
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const atras = () => {
    if (window.history.length > 1) router.back();
    else router.push(rutaEnIdioma(volver?.ruta ?? "/liga", idioma));
  };

  const hayAcciones = !sinAcciones && (Boolean(onCompartir) || esDueno || puedeCopiar || true);

  return (
    <header className="cab centrada fi-cab">
      <button
        type="button"
        className="fi-atras"
        aria-label={t("ficha_volver_aria", { destino })}
        onClick={atras}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19 12H5M11 6l-6 6 6 6" />
        </svg>
        <span className="fi-atras-txt">{destino}</span>
      </button>

      <p className="cab-titulo">{nombre}</p>

      {!sinAcciones && hayAcciones ? (
        <div className="cab-der fi-capsula">
          {onCompartir && (
            <button
              type="button"
              className="fi-cab-btn fi-compartir"
              aria-label={t("ficha_compartir_aria", { name: nombre })}
              onClick={onCompartir}
            >
              {ICONO_COMPARTIR}
              <span className="fi-cab-etiq">{t("mias_compartir")}</span>
            </button>
          )}
          {esDueno ? (
            <Link
              className="fi-cab-btn fi-accion"
              href={`/crear/${idEstrategia}`}
              aria-label={t("app_ficha_editar")}
            >
              {ICONO_EDITAR}
              <span className="fi-cab-etiq">{t("app_ficha_editar")}</span>
            </Link>
          ) : (
            <>
              {puedeCopiar && (
                <button
                  type="button"
                  className="fi-cab-btn fi-copiar"
                  disabled={ocupado}
                  aria-label={t("strategies_copy_adjust")}
                  onClick={onCopiar}
                >
                  {ICONO_COPIAR}
                  <span className="fi-cab-etiq">{t("strategies_copy_adjust")}</span>
                </button>
              )}
              <button
                type="button"
                className="fi-cab-btn fi-reportar"
                disabled={ocupado}
                aria-label={t("app_ficha_reportar")}
                onClick={onReportar}
              >
                {ICONO_REPORTAR}
                <span className="fi-cab-etiq">{t("app_ficha_reportar")}</span>
              </button>
            </>
          )}
        </div>
      ) : (
        <span aria-hidden="true" />
      )}
    </header>
  );
}
