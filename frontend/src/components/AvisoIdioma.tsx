"use client";

// Aviso de idioma: sale una vez por navegador, si la página no está en el idioma del dispositivo.
// Se escribe en el idioma del visitante, no en el de la página. Cualquier respuesta queda en `vennett_locale`,
// así que no vuelve a salir; «Sí» lleva a la otra versión y «No» deja la página como está.
import { useState, useSyncExternalStore } from "react";
import { browserText } from "@/i18n/browser";
import { cargarDocumento } from "@/i18n/documento";
import { deviceLocale, LOCALE_COOKIE, readCookie, recordarIdioma, type Locale } from "@/i18n/locale";
import "./aviso-idioma.css";

type Props = {
  idioma: Locale;
  enlaces?: Record<Locale, string>;
  onElegir?: (idioma: Locale) => void;
};

const otro = (idioma: Locale): Locale => (idioma === "es" ? "en" : "es");
const sinSuscripcion = () => () => {};

export function AvisoIdioma({ idioma, enlaces, onElegir }: Props) {
  // «Sí» y «No» cierran el aviso aquí; la cookie que dejan evita que vuelva en otra visita.
  const [cerrado, setCerrado] = useState(false);
  // En el servidor y en la hidratación no sale nada: el dispositivo solo se lee en el navegador.
  const pideAviso = useSyncExternalStore(
    sinSuscripcion,
    () => !readCookie(LOCALE_COOKIE, document.cookie) && deviceLocale(navigator.languages, navigator.language) !== idioma,
    () => false,
  );

  if (!pideAviso || cerrado) return null;
  const destino = otro(idioma);
  const nombre = (codigo: Locale) => browserText(codigo === "en" ? "idioma_nombre_en" : "idioma_nombre_es");
  const pregunta = browserText("idioma_aviso_pregunta", { pagina: nombre(idioma), destino: nombre(destino) });

  const cambiar = () => {
    recordarIdioma(destino);
    setCerrado(true);
    if (enlaces) cargarDocumento(enlaces[destino]);
    else onElegir?.(destino);
  };
  const seguir = () => {
    recordarIdioma(idioma);
    setCerrado(true);
  };

  return <div className="aviso-idioma" role="region" aria-label={pregunta}>
    <p className="aviso-idioma-texto">{pregunta}</p>
    <div className="aviso-idioma-acciones">
      <button type="button" className="aviso-idioma-si" lang={destino} onClick={cambiar}>
        {browserText("idioma_aviso_si", { destino: nombre(destino) })}
      </button>
      <button type="button" className="aviso-idioma-no" onClick={seguir}>{browserText("idioma_aviso_no")}</button>
    </div>
  </div>;
}
