"use client";

// Cabecera de la ficha como v16: botón atrás circular, título al bajar y cápsula con «···» y compartir.

import { useState } from "react";
import Link from "@/components/Enlace";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { hayOrigenInterno } from "@/lib/liga/origen";
import { leerVolver } from "@/lib/liga/volver";
import { useMontado } from "@/lib/montado";
import { CabeceraApp } from "../../_ui/CabeceraApp";
import { Hoja } from "../../_ui/Hoja";

type Props = {
  nombre: string;
  idEstrategia: string;
  esDueno: boolean;
  puedeCopiar: boolean;
  ocupado: boolean;
  onCopiar: () => void;
  onReportar: () => void;
  onCompartir?: () => void;
  /** Columna de escritorio en Liga: la × cierra la ficha y vuelve a la lista ancha. */
  alCerrar?: () => void;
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

const ICONO_MAS = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </svg>
);

const ICONO_CERRAR = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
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
  alCerrar,
  sinAcciones = false,
}: Props) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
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
    if (pathname && hayOrigenInterno(pathname)) router.back();
    else router.push(rutaEnIdioma(volver?.ruta ?? "/liga", idioma));
  };

  const [menuAbierto, setMenuAbierto] = useState(false);
  const hayAcciones = !sinAcciones;

  return (
    <>
      <CabeceraApp
        className="fi-cab"
        classDerecha="fi-capsula"
        sinCampana
        comoTitulo="p"
        titulo={nombre}
        volver={{
          etiqueta: t("ficha_volver_aria", { destino }),
          onClick: atras,
          className: "fi-atras",
          texto: destino,
        }}
        derecha={!sinAcciones && hayAcciones ? (
          <>
            <button
              type="button"
              className="fi-cab-btn fi-mas"
              aria-label={t("app_ficha_mas_aria")}
              onClick={() => setMenuAbierto(true)}
            >
              {ICONO_MAS}
              <span className="fi-cab-etiq">{t("app_ficha_mas_aria")}</span>
            </button>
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
            {alCerrar && (
              <button
                type="button"
                className="fi-cab-btn fi-cerrar"
                aria-label={t("app_ficha_cerrar_aria")}
                onClick={alCerrar}
              >
                {ICONO_CERRAR}
                <span className="fi-cab-etiq">{t("app_ficha_cerrar_aria")}</span>
              </button>
            )}
          </>
        ) : undefined}
      />
      {!sinAcciones && hayAcciones && (
        <Hoja
          abierta={menuAbierto}
          titulo={nombre}
          accion={t("app_mias_menu_cancelar")}
          onCerrar={() => setMenuAbierto(false)}
        >
          <div className="fi-hoja-lista">
            {esDueno && (
              <Link
                replace
                className="fi-hoja-opcion"
                href={`/crear/${idEstrategia}`}
                aria-label={t("app_ficha_editar")}
                onClick={() => setMenuAbierto(false)}
              >
                {ICONO_EDITAR}
                {t("app_ficha_editar")}
              </Link>
            )}
            {!esDueno && puedeCopiar && (
              <button
                type="button"
                className="fi-hoja-opcion"
                disabled={ocupado}
                aria-label={t("strategies_copy_adjust")}
                onClick={() => { setMenuAbierto(false); onCopiar(); }}
              >
                {ICONO_COPIAR}
                {t("strategies_copy_adjust")}
              </button>
            )}
            {!esDueno && (
              <button
                type="button"
                className="fi-hoja-opcion"
                disabled={ocupado}
                aria-label={t("app_ficha_reportar")}
                onClick={() => { setMenuAbierto(false); onReportar(); }}
              >
                {ICONO_REPORTAR}
                {t("app_ficha_reportar")}
              </button>
            )}
          </div>
        </Hoja>
      )}
    </>
  );
}
