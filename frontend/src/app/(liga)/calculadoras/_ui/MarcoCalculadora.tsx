import type { ReactNode } from "react";
import Link from "@/components/Enlace";
import type { Locale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { JsonLd, migasJsonLd } from "@/lib/jsonLd";
import { URL_PUBLICA } from "@/lib/sitio";
import type { Calculadora } from "../catalogo";
import type { TraductorCalc } from "./formato";
import { IconoCheck, IconoPapel } from "./IconosCalc";
import { Relacionadas } from "./Relacionadas";
import "./calculadoras.css";

export interface MarcoCalculadoraProps {
  calculadora: Calculadora;
  idioma: Locale;
  t: TraductorCalc;
  bajada: string;
  ejemploResuelto: string;
  nota: string;
  children: ReactNode;
  comoSeCalcula?: ReactNode;
  claveConfianza?: string;
}

export function jsonLdCalculadora(calculadora: Calculadora, idioma: Locale, t: TraductorCalc) {
  const url = urlsDeIdiomas(URL_PUBLICA, calculadora.ruta)[idioma];
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: t(calculadora.claveH1),
      description: t(calculadora.claveMetaDescripcion),
      url,
      inLanguage: idioma,
      applicationCategory: "FinanceApplication",
      operatingSystem: "Any",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
      publisher: { "@type": "Organization", name: "Vennett", url: URL_PUBLICA },
    },
    migasJsonLd(idioma, [
      { nombre: t("calc_indice_titulo"), ruta: "/calculadoras" },
      { nombre: t(calculadora.claveMiga), ruta: calculadora.ruta },
    ]),
  ];
}

export function MarcoCalculadora({
  calculadora,
  idioma,
  t,
  bajada,
  ejemploResuelto,
  nota,
  children,
  comoSeCalcula,
  claveConfianza,
}: MarcoCalculadoraProps) {
  const datos = jsonLdCalculadora(calculadora, idioma, t);
  const confianza =
    claveConfianza ?? (calculadora.clave === "activos" ? "activos_confianza_cierres" : "calc_confianza_navegador");
  return (
    <main className="calc-pagina">
      <div className="calc-contenedor">
        <JsonLd datos={datos} />
        <nav className="calc-migas" aria-label={t("calc_migas_aria")}>
          <Link href="/calculadoras">{t("calc_indice_titulo")}</Link>
          <span aria-hidden="true">/</span>
          <span>{t(calculadora.claveMiga)}</span>
        </nav>

        <h1>{t(calculadora.claveH1)}</h1>
        <p className="calc-bajada">
          {bajada} {ejemploResuelto}
        </p>

        <div className="calc-pastillas">
          <span className="calc-confianza">
            <IconoCheck />
            {t(confianza)}
          </span>
          <span className="calc-confianza">
            <IconoPapel />
            {t("calc_confianza_nada")}
          </span>
        </div>

        <p className="calc-aviso-datos">{t("calc_aviso_arranque")}</p>

        {children}

        {comoSeCalcula}

        <p className="calc-nota">{nota}</p>

        <Relacionadas slugActual={calculadora.slug} t={t} />
      </div>
    </main>
  );
}
