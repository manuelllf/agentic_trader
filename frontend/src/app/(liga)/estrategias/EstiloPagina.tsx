import Link from "@/components/Enlace";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { escaparJsonLd } from "@/lib/blog/publico";
import { URL_PUBLICA } from "@/lib/sitio";
import { Chevron } from "../aprender/_ui/Guias";
import "../_portada/portada.css";
import { EjemploResultado } from "./EjemploResultado";
import { CLAVES_PESO, ESTILOS, PESO_MAXIMO, type Estilo, slugDeEstilo, valorRegla } from "./estilos";

/** Página pública de un estilo: lo que mira, lo que cuesta, sus reglas con los valores de la hoja de Crear. */
export async function EstiloPagina({ estilo }: { estilo: Estilo }) {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const prefijo = idioma === "en" ? "/en" : "";
  const slug = slugDeEstilo(estilo.clave);
  const url = `${URL_PUBLICA}${prefijo}/estrategias/${slug}`;
  const titulo = t(`builder_style_${estilo.clave}_titulo`);
  const datos = [
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: `${URL_PUBLICA}${prefijo || "/"}` },
        { "@type": "ListItem", position: 2, name: t("estr_cabecera"), item: `${URL_PUBLICA}${prefijo}/estrategias` },
        { "@type": "ListItem", position: 3, name: titulo, item: url },
      ],
    },
    {
      "@context": "https://schema.org", "@type": "WebPage",
      name: titulo, description: t(`estr_estilo_${estilo.clave}_descripcion`),
      url, inLanguage: idioma, isPartOf: { "@type": "WebSite", name: "Vennett", url: URL_PUBLICA },
    },
  ];
  const otros = ESTILOS.filter((e) => e.clave !== estilo.clave);
  return (
    <div className="bloque-pub">
    <main className="scroll lv-pagina pg-pagina">
      <div className="pg">
        <script type="application/ld+json">{escaparJsonLd(datos)}</script>
        <p className="pg-de">{t("estr_aprender_estilos_titulo")}</p>
        <h1>{titulo}</h1>
        <p className="pg-lead">{t(`builder_style_${estilo.clave}_descripcion`)}</p>

        <div className="pg-txt">
          <p><b>{t("app_crear_se_fija_en")}</b> {t(`builder_style_${estilo.clave}_mira`)}</p>
          <p><b>{t("app_crear_suele_costar")}</b> {t(`builder_style_${estilo.clave}_cuesta`)}</p>
        </div>

        <EjemploResultado clave={estilo.clave} t={t} idioma={idioma} />

        <div className="acciones" style={{ marginTop: 32, display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Link className="btn pri" href="/#tu-idea">{t("estr_estilo_crear")}</Link>
          <Link className="btn" href="/liga">{t("estr_sig_clasificacion")}</Link>
        </div>

        <details className="todo">
        <summary>{t("estr_estilo_todos")}</summary>
        <h2 className="pg-sec">{t("estr_estilo_reglas")}</h2>
        <ul className="cu-grupo">
          {estilo.reglas.map((r) => (
            <li key={r.clave}>
              <div className="cu-celda">
                <span>{t(`estr_regla_titulo_${r.clave}`)}</span>
                <span className="valor">{valorRegla(r, t, idioma)}</span>
              </div>
            </li>
          ))}
        </ul>

        <h2 className="pg-sec">{t("estr_estilo_pesos")}</h2>
        <ul className="cu-grupo">
          {CLAVES_PESO.map((clave) => {
            const valor = estilo.pesos[clave] ?? 0;
            return (
              <li key={clave}>
                <div className="est-peso">
                  <div className="est-peso-fila">
                    <span>{t(`estr_peso_${clave}`)}</span>
                    <b>{t("estr_estilo_valor_peso", { valor, maximo: PESO_MAXIMO })}</b>
                  </div>
                  <div className="est-peso-pista" aria-hidden="true">
                    <i style={{ width: `${(valor / PESO_MAXIMO) * 100}%` }} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        <h2 className="pg-sec">{t("estr_estilo_cartera")}</h2>
        <ul className="cu-grupo">
          <li><div className="cu-celda"><span>{t("estr_estilo_empresas")}</span><span className="valor">{estilo.n_empresas}</span></div></li>
          <li><div className="cu-celda"><span>{t("estr_estilo_reparto")}</span><span className="valor">{estilo.reparto === "igual" ? t("estr_estilo_reparto_igual") : estilo.reparto}</span></div></li>
          <li><div className="cu-celda"><span>{t("estr_estilo_tope")}</span><span className="valor">{estilo.max_por_sector > 0 ? estilo.max_por_sector : t("estr_estilo_sin_tope")}</span></div></li>
        </ul>

        </details>

        <h2 className="pg-sec">{t("estr_estilo_otros")}</h2>
        <ul className="cu-grupo">
          {otros.map((o) => (
            <li key={o.clave}>
              <Link className="cu-celda alta" href={`/estrategias/${slugDeEstilo(o.clave)}`}>
                <span className="t"><b>{t(`builder_style_${o.clave}_titulo`)}</b><small>{t(`builder_style_${o.clave}_descripcion`)}</small></span>
                <span />
                <Chevron />
              </Link>
            </li>
          ))}
        </ul>
        <p className="pg-pie">{t("estr_pie")}</p>
      </div>
    </main>
    </div>
  );
}
