import { Fragment } from "react";
import Link from "@/components/Enlace";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { escaparJsonLd } from "@/lib/blog/publico";
import { URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { Chevron } from "../aprender/_ui/Guias";
import { Contacto } from "../legal/datos";
import "../liga/ranking.css";
import "../_ui/grupos.css";
import "../_ui/paginas.css";

const MOTIVOS = [
  ["contacto_general_titulo", "contacto_general", "general"],
  ["contacto_datos_titulo", "contacto_datos", "legal"],
  ["contacto_abuso_titulo", "contacto_abuso", "abuso"],
] as const;

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({ titulo: `${t("contacto_title")} · Vennett`, descripcion: t("meta_contacto_descripcion"), idioma, ruta: "/contacto" });
}

export default async function PaginaContacto() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  const locale = normalizeLocale(idioma) ?? "es";
  const datos = {
    "@context": "https://schema.org", "@type": "ContactPage", name: t("contacto_title"), inLanguage: locale,
    url: urlsDeIdiomas(URL_PUBLICA, "/contacto")[locale],
    publisher: { "@type": "Organization", name: "Vennett", url: URL_PUBLICA },
  };
  return (
    <main className="scroll lv-pagina pg-pagina">
      <div className="pg pg-doc">
        <script type="application/ld+json">{escaparJsonLd(datos)}</script>
        <h1>{t("contacto_title")}</h1>
        <p className="pg-lead">{t("contacto_lead")}</p>

        {MOTIVOS.map(([titulo, texto, uso]) => (
          <Fragment key={titulo}>
            <h2 className="pg-sec">{t(titulo)}</h2>
            <ul className="cu-grupo">
              <li><div className="cu-celda texto">{t.rich(texto, { correo: () => <Contacto uso={uso} /> })}</div></li>
            </ul>
          </Fragment>
        ))}

        <ul className="cu-grupo">
          <li>
            <Link className="cu-celda alta" href="/legal/aviso">
              <span className="t"><b>{t("about_aviso")}</b><small>{t("about_aviso_sub")}</small></span><span /><Chevron />
            </Link>
          </li>
        </ul>
      </div>
    </main>
  );
}
