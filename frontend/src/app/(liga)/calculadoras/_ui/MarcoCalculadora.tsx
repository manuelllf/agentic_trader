import type { ReactNode } from "react";
import Link from "@/components/Enlace";
import type { Locale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { JsonLd, migasJsonLd } from "@/lib/jsonLd";
import { ORDEN_ESTILOS, type PortadaDemo } from "@/lib/liga/portada";
import { URL_PUBLICA } from "@/lib/sitio";
import type { Calculadora } from "../catalogo";
import { BloqueVennett, type DatosVennett } from "./BloqueVennett";
import type { TraductorCalc } from "./formato";
import { IconoCheck, IconoPapel } from "./IconosCalc";
import { ArticulosCalculadora } from "./ArticulosCalculadora";
import { Relacionadas } from "./Relacionadas";
import "./calculadoras.css";

export interface PreguntaFaq {
  titulo: string;
  texto: string;
}

export interface MarcoCalculadoraProps {
  calculadora: Calculadora;
  idioma: Locale;
  t: TraductorCalc;
  bajada?: string;
  ejemploResuelto: string;
  nota: string;
  children: ReactNode;
  comoSeCalcula?: ReactNode;
  claveConfianza?: string;
  demo?: PortadaDemo | null;
  faq?: readonly PreguntaFaq[];
  featureList?: readonly string[];
}

function datosVennett(demo: PortadaDemo | null | undefined): DatosVennett | null {
  if (!demo || !demo.notas_del) return null;
  const estilos: DatosVennett["estilos"] = {};
  for (const clave of ORDEN_ESTILOS) {
    const estilo = demo.estilos[clave];
    if (!estilo) return null;
    estilos[clave] = {
      pasan: Number(estilo.pasan),
      elegidas: (estilo.elegidas ?? estilo.cinco ?? []).slice(0, 3).map((c) => ({
        nombre: c.nombre,
        nota: Number(c.nota),
      })),
    };
  }
  return { total: Number(demo.total), fecha: demo.notas_del, estilos };
}

export function jsonLdCalculadora(
  calculadora: Calculadora,
  idioma: Locale,
  t: TraductorCalc,
  detalles?: { faq?: readonly PreguntaFaq[]; featureList?: readonly string[] },
) {
  const url = urlsDeIdiomas(URL_PUBLICA, calculadora.ruta)[idioma];
  const datos: Record<string, unknown>[] = [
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
      ...(detalles?.featureList?.length ? { featureList: [...detalles.featureList] } : {}),
    },
    migasJsonLd(idioma, [
      { nombre: t("calc_indice_titulo"), ruta: "/calculadoras" },
      { nombre: t(calculadora.claveMiga), ruta: calculadora.ruta },
    ]) as Record<string, unknown>,
  ];
  if (detalles?.faq?.length) {
    datos.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: detalles.faq.map((p) => ({
        "@type": "Question",
        name: p.titulo,
        acceptedAnswer: { "@type": "Answer", text: p.texto },
      })),
    });
  }
  return datos;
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
  demo,
  faq,
  featureList,
}: MarcoCalculadoraProps) {
  const datos = jsonLdCalculadora(calculadora, idioma, t, { faq, featureList });
  const vennett = datosVennett(demo);
  const confianza =
    claveConfianza ?? (calculadora.clave === "activos" ? "activos_confianza_cierres" : "calc_confianza_navegador");
  return (
    <main className="calc-pagina">
      <div className="calc-contenedor">
        <JsonLd datos={datos} />
        <nav className="calc-migas" aria-label={t("calc_migas_aria")}>
          <Link prefetch={false} href="/calculadoras">{t("calc_indice_titulo")}</Link>
          <span aria-hidden="true">/</span>
          <span>{t(calculadora.claveMiga)}</span>
        </nav>

        <h1>{t(calculadora.claveH1)}</h1>
        {(bajada || ejemploResuelto) && (
          <p className="calc-bajada">
            {bajada ? `${bajada} ` : ""}
            {ejemploResuelto}
          </p>
        )}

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

        {vennett && <BloqueVennett datos={vennett} />}

        {comoSeCalcula}

        <p className="calc-nota">{nota}</p>

        <ArticulosCalculadora clave={calculadora.clave} idioma={idioma} t={t} />
        <Relacionadas slugActual={calculadora.slug} t={t} />
      </div>
    </main>
  );
}
