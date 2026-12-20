import Link from "@/components/Enlace";
import type { ReactNode } from "react";
import { VERSION_LEGAL, fechaLegal } from "./datos";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { Chevron } from "../cuenta/marco";
import { JsonLd } from "@/lib/jsonLd";
import { URL_PUBLICA } from "@/lib/sitio";
import { IndiceDocumento } from "../_ui/IndiceDocumento";
import "../liga/ranking.css";
import "../_ui/grupos.css";
import "../_ui/paginas.css";

export type DocumentoLegal = "aviso" | "privacidad" | "terminos" | "cookies" | "borrar";

const DOCUMENTOS: [DocumentoLegal, string][] = [
  ["aviso", "legal_notice_title"],
  ["privacidad", "legal_privacy_title"],
  ["terminos", "legal_terms_short"],
  ["cookies", "legal_cookies_title"],
];

// Envoltorio de las páginas legales. `resumen` es la primera capa: lo esencial en pocas líneas.
export async function PlantillaLegal({
  titulo, actual, resumen, children,
}: { titulo: string; tituloCorto?: string; actual: DocumentoLegal; resumen?: ReactNode[]; children: ReactNode }) {
  const t = await getTranslations();
  const locale = normalizeLocale(await getLocale()) ?? "es";
  const url = urlsDeIdiomas(URL_PUBLICA, `/legal/${actual === "borrar" ? "borrar-cuenta" : actual}`)[locale];
  const datos = [
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: urlsDeIdiomas(URL_PUBLICA, "/")[locale] },
        { "@type": "ListItem", position: 2, name: titulo, item: url },
      ],
    },
    {
      "@context": "https://schema.org", "@type": "WebPage", name: titulo,
      description: t(`meta_legal_${actual}_descripcion`), url, inLanguage: locale,
      isPartOf: { "@type": "WebSite", name: "Vennett", url: URL_PUBLICA },
    },
  ];
  return (
    <main className="scroll lv-pagina pg-pagina">
      <JsonLd datos={datos} />
      <div className="pg pg-legal pg-doc">
        <h1>{titulo}</h1>
        <p className="legal-fecha">{t("legal_last_updated", { date: fechaLegal(locale), version: VERSION_LEGAL })}</p>
        <IndiceDocumento etiqueta={t("doc_toc_titulo")} />
        {resumen && (
          <section className="legal-resumen" aria-label={t("legal_summary_aria")}>
            <h2>{t("legal_summary_heading")}</h2>
            <ul>
              {resumen.map((linea, i) => <li key={i}>{linea}</li>)}
            </ul>
          </section>
        )}
        {children}
        <p className="cu-cab">{t("legal_other_documents_aria")}</p>
        <ul className="cu-grupo">
          {DOCUMENTOS.filter(([doc]) => doc !== actual).map(([doc, clave]) => (
            <li key={doc}>
              <Link className="cu-celda" href={`/legal/${doc}`}><span>{t(clave)}</span><span /><Chevron /></Link>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
