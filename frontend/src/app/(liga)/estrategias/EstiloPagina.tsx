import Link from "@/components/Enlace";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { escaparJsonLd } from "@/lib/blog/publico";
import { URL_PUBLICA } from "@/lib/sitio";
import { leerPortadaDemo } from "@/lib/liga/portada";
import { AutorBloque, type TextosAutor } from "@/components/FirmaAutor";
import "../_portada/portada.css";
import { Criba, type DatosCriba } from "./Criba";
import { Migas } from "./Migas";
import { CLAVES_PESO, ESTILOS, PESO_MAXIMO, type Estilo, slugDeEstilo, valorRegla } from "./estilos";
import { PANTALLAS, claveCorto } from "../pantallas/catalogo";
import { hrefCrearConEstilo } from "../_ui/enlacesPublicos";

// Listas del screener con la misma idea que las reglas del estilo; ids del catálogo de pantallas.
const SCREENER_ESTILO: Partial<Record<string, readonly string[]>> = {
  calidad: ["margen", "roe"], crecimiento: ["crecimiento"], balance: ["caja", "roe"],
  castigadas: ["per_bajo"], pequenas: ["pequenas"],
  defensivas: ["salud"],
};

/** Página pública de un estilo: lo que mira, lo que cuesta, sus reglas con los valores de la hoja de Crear. */
export async function EstiloPagina({ estilo }: { estilo: Estilo }) {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const demo = await leerPortadaDemo(idioma);
  const delEstilo = demo?.estilos[estilo.clave];
  const datosCriba: DatosCriba | null = demo && delEstilo
    ? {
      total: demo.total, pasan: delEstilo.pasan, fecha: demo.notas_del,
      elegidas: (delEstilo.elegidas ?? delEstilo.cinco).map((c) => ({ nombre: c.nombre, nota: Number(c.nota) })),
    }
    : null;
  const fechaEscaneo = demo?.notas_del ?? null;
  const slug = slugDeEstilo(estilo.clave);
  const url = urlsDeIdiomas(URL_PUBLICA, `/estrategias/${slug}`)[idioma];
  const titulo = t(`builder_style_${estilo.clave}_titulo`);
  const textosAutor: TextosAutor = {
    rol: t("estr_autor_creador"), linkedin: t("estr_autor_linkedin"),
    x: t("estr_autor_x"), quienes: t("estr_autor_quienes"), etiqueta: t("estr_autor_etiqueta"),
  };
  const datos = [
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: urlsDeIdiomas(URL_PUBLICA, "/")[idioma] },
        { "@type": "ListItem", position: 2, name: t("estr_cabecera"), item: urlsDeIdiomas(URL_PUBLICA, "/estrategias")[idioma] },
        { "@type": "ListItem", position: 3, name: titulo, item: url },
      ],
    },
    {
      "@context": "https://schema.org", "@type": "WebPage",
      name: titulo, description: t(`estr_estilo_${estilo.clave}_descripcion`),
      url, inLanguage: idioma,
      ...(fechaEscaneo ? { dateModified: fechaEscaneo } : {}),
      isPartOf: { "@type": "WebSite", name: "Vennett", url: URL_PUBLICA },
    },
  ];
  const otros = ESTILOS.filter((e) => e.clave !== estilo.clave);
  return (
    <div className="bloque-pub">
    <main className="scroll lv-pagina pg-pagina est-pagina est-detalle est-detalle-estilo">
      <div className="pg">
        <script type="application/ld+json">{escaparJsonLd(datos)}</script>
        <Migas t={t} actual={t("estr_migas_estilo")} />
        <div className="est-rejilla">
          <div className="est-columna">
            <h1>{titulo}</h1>
            <p className="pg-lead">{t(`builder_style_${estilo.clave}_descripcion`)}</p>
            <AutorBloque idioma={idioma} textos={textosAutor} />

            <div className="lo-esencial">
              <p><b>{t("app_crear_se_fija_en")}</b> {t(`builder_style_${estilo.clave}_mira`)}</p>
              <p><b>{t("app_crear_suele_costar")}</b> {t(`builder_style_${estilo.clave}_cuesta`)}</p>
            </div>

            <h2 className="pg-sec">{t(`estr_estilo_${estilo.clave}_tesis_titulo`)}</h2>
            <p className="pg-txt">{t(`estr_estilo_${estilo.clave}_tesis_texto`)}</p>

            <Criba estilo={estilo} datos={datosCriba} idioma={idioma} />

            {(SCREENER_ESTILO[estilo.clave]?.length ?? 0) > 0 && <>
              <h2 className="pg-sec">{t("learn_screener_titulo")}</h2>
              <ul className="cu-grupo">{(SCREENER_ESTILO[estilo.clave] ?? []).map(id => PANTALLAS.find(p => p.id === id)).filter(Boolean).map(p => <li key={p!.id}>
                <Link prefetch={false} className="cu-celda alta" href={`/screener/${p!.slug}`}><span className="t"><b>{t(claveCorto(p!.id))}</b></span><span /></Link>
              </li>)}</ul>
            </>}
          </div>

          <aside className="est-lado">
            <div className="est-ficha-clave">
              <h2>{t("estr_estilo_cartera")}</h2>
              <dl>
                <div><dt>{t("estr_estilo_empresas")}</dt><dd>{estilo.n_empresas}</dd></div>
                <div><dt>{t("estr_estilo_reparto")}</dt><dd>{estilo.reparto === "igual" ? t("estr_estilo_reparto_igual") : estilo.reparto}</dd></div>
                <div><dt>{t("estr_estilo_tope")}</dt><dd>{estilo.max_por_sector > 0 ? estilo.max_por_sector : t("estr_estilo_sin_tope")}</dd></div>
              </dl>
            </div>
            <div className="est-cta-caja">
              <h2 className="est-solo-desk">{t("estr_sig_titulo")}</h2>
              <div className="acciones est-acciones-estilo">
                <Link prefetch={false} className="btn pri" href={hrefCrearConEstilo(estilo.clave, idioma)}>{t("estr_estilo_crear")}</Link>
                <Link prefetch={false} className="btn" href="/liga">{t("estr_sig_clasificacion")}</Link>
              </div>
            </div>
          </aside>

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
        </div>

        <h2 className="pg-sec">{t("estr_estilo_otros")}</h2>
        <div className="grid-tarjetas t3">
          {otros.map((o) => (
            <Link key={o.clave} prefetch={false} className="tarjeta enlace-tarjeta" href={`/estrategias/${slugDeEstilo(o.clave)}`}>
              <h3>{t(`builder_style_${o.clave}_titulo`)}</h3>
              <p>{t(`builder_style_${o.clave}_descripcion`)}</p>
              <span className="enlace-texto">{t("estr_estilo_ver_reglas")}</span>
            </Link>
          ))}
        </div>
        <p className="pg-pie">{t("estr_pie")}</p>
      </div>
    </main>
    </div>
  );
}
