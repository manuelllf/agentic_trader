import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "@/components/Enlace";
import { normalizeLocale } from "@/i18n/locale";
import { JsonLd, migasJsonLd } from "@/lib/jsonLd";
import { LIMITES_MINUTO } from "@/lib/mcp/guardas";
import { metadataCompartir } from "@/lib/sitio";
import { asistentesMcpHabilitado } from "../cuenta/asistentes/habilitado";
import { ORDEN_PROVEEDORES, PROVEEDORES, URL_MCP, URL_MCP_PUBLICO } from "../cuenta/asistentes/proveedores";
import { FranjaDireccion, GuiaAsistentes, type GuiaProveedor } from "./GuiaAsistentes";
import "./asistentes.css";

const LIMITES = [
  ["asistentes_limites_leer_titulo", "asistentes_limites_leer_texto"],
  ["asistentes_limites_escribir_titulo", "asistentes_limites_escribir_texto"],
  ["asistentes_limites_no_hacer_titulo", "asistentes_limites_no_hacer_texto"],
  ["asistentes_limites_no_ver_titulo", "asistentes_limites_no_ver_texto"],
] as const;

// Título, explicación y nombres de herramienta; una prueba exige que sean las que publica cada servidor.
const HERRAMIENTAS_PUBLICO = [
  ["asistentes_h_liga_titulo", "asistentes_h_liga_texto", ["get_league_standings"]],
  ["asistentes_h_casa_titulo", "asistentes_h_casa_texto", ["get_house_strategies"]],
  ["asistentes_h_calculadora_titulo", "asistentes_h_calculadora_texto", ["run_financial_calculator"]],
  ["asistentes_h_buscar_titulo", "asistentes_h_buscar_texto", ["search_blog_articles"]],
  ["asistentes_h_leer_titulo", "asistentes_h_leer_texto", ["get_blog_article"]],
  ["asistentes_h_guias_titulo", "asistentes_h_guias_texto", ["get_glossary_guide"]],
  ["asistentes_h_catalogo_titulo", "asistentes_h_catalogo_texto", ["get_strategy_catalog"]],
  ["asistentes_h_comprobar_titulo", "asistentes_h_comprobar_texto", ["check_strategy_draft"]],
  ["asistentes_h_pantallas_titulo", "asistentes_h_pantallas_texto", ["list_stock_screens"]],
  ["asistentes_h_pantalla_titulo", "asistentes_h_pantalla_texto", ["get_stock_screen"]],
  ["asistentes_h_historial_titulo", "asistentes_h_historial_texto", ["get_house_round_history"]],
] as const;

const HERRAMIENTAS_PERSONAL = [
  ["asistentes_h_mias_titulo", "asistentes_h_mias_texto", ["get_my_strategies"]],
  ["asistentes_h_detalle_titulo", "asistentes_h_detalle_texto", ["get_my_strategy_detail"]],
  ["asistentes_h_resultados_titulo", "asistentes_h_resultados_texto", ["get_my_jornada_results"]],
  ["asistentes_h_atrib_titulo", "asistentes_h_atrib_texto", ["get_my_round_attribution"]],
  ["asistentes_h_puesto_titulo", "asistentes_h_puesto_texto", ["get_my_league_position"]],
  ["asistentes_h_borrador_titulo", "asistentes_h_borrador_texto", ["create_strategy_draft"]],
  ["asistentes_h_todo_titulo", "asistentes_h_todo_texto", HERRAMIENTAS_PUBLICO.flatMap(([, , nombres]) => nombres)],
] as const;

const PREGUNTAS_PUBLICO = [
  "asistentes_preguntas_publicas_1",
  "asistentes_preguntas_publicas_2",
  "asistentes_preguntas_publicas_3",
] as const;

const PREGUNTAS = [
  "asistentes_preguntas_1",
  "asistentes_preguntas_2",
  "asistentes_preguntas_3",
  "asistentes_preguntas_4",
  "asistentes_preguntas_5",
] as const;

const FAQ = [
  ["asistentes_faq_1_titulo", "asistentes_faq_1_texto"],
  ["asistentes_faq_2_titulo", "asistentes_faq_2_texto"],
  ["asistentes_faq_3_titulo", "asistentes_faq_3_texto"],
  ["asistentes_faq_4_titulo", "asistentes_faq_4_texto"],
  ["asistentes_faq_5_titulo", "asistentes_faq_5_texto"],
  ["asistentes_faq_6_titulo", "asistentes_faq_6_texto"],
  ["asistentes_faq_7_titulo", "asistentes_faq_7_texto"],
] as const;

// Las cifras de la página salen del código que las aplica, no de los textos.
const contar = (filas: typeof HERRAMIENTAS_PUBLICO | typeof HERRAMIENTAS_PERSONAL) => filas.reduce((n, [, , nombres]) => n + nombres.length, 0);
const CIFRAS = {
  n: contar(HERRAMIENTAS_PUBLICO),
  publico: LIMITES_MINUTO.publicoPorIp, cuenta: LIMITES_MINUTO.personalPorCuenta, ip: LIMITES_MINUTO.personalPorIp,
};

export async function generateMetadata() {
  if (!asistentesMcpHabilitado()) notFound();
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({
    titulo: t("asistentes_meta_titulo"),
    descripcion: t("asistentes_meta_descripcion"),
    idioma,
    ruta: "/mcp",
    imagenPropia: { ruta: `/og-mcp-${normalizeLocale(idioma) ?? "es"}.png`, alt: t("asistentes_imagen_alt") },
  });
}

export default async function McpPagina() {
  if (!asistentesMcpHabilitado()) notFound();
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const datos = [
    migasJsonLd(idioma, [{ nombre: t("asistentes_titulo"), ruta: "/mcp" }]),
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: FAQ.map(([titulo, texto]) => ({
        "@type": "Question",
        name: t(titulo),
        acceptedAnswer: { "@type": "Answer", text: t(texto, CIFRAS) },
      })),
    },
  ];

  const proveedores: GuiaProveedor[] = ORDEN_PROVEEDORES.map((id) => {
    const prov = PROVEEDORES[id];
    return {
      id,
      nombre: prov.nombre,
      web: prov.web,
      disp: t(prov.dispKey),
      pasos: prov.pasosKeys.map((clave) => t(clave)),
      nota: t(prov.notaKey),
      clientId: prov.clientId,
    };
  });

  const copia = {
    etiqueta: t("asistentes_direccion"),
    copiar: t("asistentes_guia_copiar_direccion"),
    copiada: t("asistentes_guia_direccion_copiada"),
    fallo: t("asistentes_guia_copia_fallo"),
  };

  const herramientas = (id: string, filas: typeof HERRAMIENTAS_PUBLICO | typeof HERRAMIENTAS_PERSONAL) => (
    <dl className="asist-limites" id={id}>
      {filas.map(([titulo, texto, nombres]) => (
        <div key={titulo} className="asist-lim-fila">
          <dt>{t(titulo)}</dt>
          <dd>
            {t(texto, CIFRAS)}
            <span className="asist-nombres">{nombres.map((nombre) => <code key={nombre}>{nombre}</code>)}</span>
          </dd>
        </div>
      ))}
    </dl>
  );

  return (
    <main className="scroll lv-pagina pg-pagina asist-pagina">
      <JsonLd datos={datos} />
      <div className="asist-hoja">
        <section className="asist-sec asist-hero">
          <div className="asist-wrap">
            <h1>{t("asistentes_titulo")}</h1>
            <p className="asist-lead">{t("asistentes_bajada")}</p>
            <div className="asist-hero-ctas">
              <a className="asist-btn asist-btn-pri" href="#conectar">{t("asistentes_cta_conectar")}</a>
              <a className="asist-btn asist-btn-sec" href="#herramientas">{t("asistentes_cta_herramientas")}</a>
            </div>
          </div>
        </section>

        <section className="asist-sec" id="conectores">
          <div className="asist-wrap">
            <div className="asist-sec-head">
              <h2>{t("asistentes_conectores_titulo")}</h2>
              <p>{t("asistentes_conectores_texto")}</p>
            </div>
            <div className="asist-dos">
              <div className="asist-guia-card">
                <div className="asist-guia-cab">
                  <h3>{t("asistentes_publico_nombre")}</h3>
                  <p>{t("asistentes_publico_meta", { n: contar(HERRAMIENTAS_PUBLICO) })}</p>
                </div>
                <FranjaDireccion url={URL_MCP_PUBLICO} {...copia} />
                <p className="asist-txt">{t("asistentes_publico_texto")}</p>              </div>
              <div className="asist-guia-card">
                <div className="asist-guia-cab">
                  <h3>{t("asistentes_personal_nombre")}</h3>
                  <p>{t("asistentes_personal_meta", { n: contar(HERRAMIENTAS_PERSONAL) })}</p>
                </div>
                <FranjaDireccion url={URL_MCP} {...copia} />
                <p className="asist-txt">{t("asistentes_personal_texto")}</p>
              </div>
            </div>
          </div>
        </section>

        <section className="asist-sec" id="conectar">
          <div className="asist-wrap">
            <div className="asist-sec-head">
              <h2>{t("asistentes_guia_titulo")}</h2>
              <p><b>{t("asistentes_guia_publico_titulo")}</b> {t("asistentes_guia_publico_texto")} <code>{URL_MCP_PUBLICO}</code></p>
              <p><b>{t("asistentes_guia_personal_titulo")}</b> {t("asistentes_guia_personal_texto")}</p>
            </div>
            <GuiaAsistentes
              proveedores={proveedores}
              etiquetas={{
                urlMcp: URL_MCP,
                direccion: t("asistentes_guia_direccion"),
                copiarDireccion: t("asistentes_guia_copiar_direccion"),
                direccionCopiada: t("asistentes_guia_direccion_copiada"),
                tabsAria: t("asistentes_guia_tabs_aria"),
                idCliente: t("app_cuenta_asistentes_id_cliente"),
                copiarCliente: t("app_cuenta_asistentes_copiar"),
                clienteCopiado: t("app_cuenta_asistentes_copiado"),
                copiaFallo: t("asistentes_guia_copia_fallo"),
              }}
            />
            <p className="asist-guia-extra">{t("asistentes_guia_extra")}</p>
            <p className="asist-guia-extra">
              <a className="asist-a" href="https://glama.ai/mcp/connectors/app.vennett/vennett" target="_blank" rel="noopener noreferrer">
                {t("asistentes_glama_enlace")}
              </a>
            </p>
          </div>
        </section>

        <section className="asist-sec" id="herramientas">
          <div className="asist-wrap">
            <div className="asist-sec-head">
              <h2>{t("asistentes_herramientas_titulo")}</h2>
              <p>{t("asistentes_herramientas_texto")}</p>
            </div>
            <h3 className="asist-sub">{t("asistentes_publico_nombre")}</h3>
            {herramientas("herramientas-publicas", HERRAMIENTAS_PUBLICO)}
            <h3 className="asist-sub">{t("asistentes_personal_nombre")}</h3>
            {herramientas("herramientas-personales", HERRAMIENTAS_PERSONAL)}
          </div>
        </section>

        <section className="asist-sec" id="permisos">
          <div className="asist-wrap">
            <div className="asist-sec-head">
              <h2>{t("asistentes_limites_titulo")}</h2>
              <p>{t("asistentes_limites_intro")}</p>
            </div>
            <dl className="asist-limites">
              {LIMITES.map(([titulo, texto]) => (
                <div key={titulo} className="asist-lim-fila">
                  <dt>{t(titulo)}</dt>
                  <dd>{t(texto)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="asist-sec">
          <div className="asist-wrap">
            <div className="asist-sec-head">
              <h2>{t("asistentes_preguntas_titulo")}</h2>
              <p>{t("asistentes_preguntas_intro")}</p>
            </div>
            <h3 className="asist-sub">{t("asistentes_preguntas_publico_titulo")}</h3>
            <ul className="asist-preguntas">
              {PREGUNTAS_PUBLICO.map((clave) => (
                <li key={clave}>{t(clave)}</li>
              ))}
            </ul>
            <h3 className="asist-sub">{t("asistentes_preguntas_personal_titulo")}</h3>
            <ul className="asist-preguntas">
              {PREGUNTAS.map((clave) => (
                <li key={clave}>{t(clave)}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="asist-sec" id="cuenta-vista">
          <div className="asist-wrap">
            <div className="asist-sec-head">
              <h2>{t("asistentes_cuenta_titulo")}</h2>
              <p>{t("asistentes_cuenta_texto")}</p>
              <Link className="asist-btn asist-btn-sec asist-btn-sm asist-cuenta-cta" href="/cuenta/asistentes">
                {t("asistentes_cuenta_enlace")}
              </Link>
            </div>
          </div>
        </section>

        <section className="asist-sec" id="faq">
          <div className="asist-wrap">
            <div className="asist-sec-head">
              <h2>{t("asistentes_faq_titulo")}</h2>
            </div>
            <dl className="asist-limites">
              {FAQ.map(([titulo, texto]) => (
                <div key={titulo} className="asist-lim-fila">
                  <dt>{t(titulo)}</dt>
                  <dd>{t(texto, CIFRAS)}</dd>
                </div>
              ))}
            </dl>
            <p className="asist-guia-extra">
              <Link className="asist-a" href="/aprender/que-es-mcp">
                {t("asistentes_guia_mcp_enlace")}
              </Link>
            </p>
          </div>
        </section>

        <section className="asist-priv">
          <div className="asist-wrap">
            <p>
              <b>{t("asistentes_privacidad_titulo")}</b>{" "}
              {t("asistentes_privacidad_texto")}{" "}
              <Link className="asist-a" href="/legal/privacidad">{t("asistentes_privacidad_enlace")}</Link>.
            </p>
          </div>
        </section>

        <section className="asist-cierre-wrap" id="crear">
          <div className="asist-wrap">
            <div className="asist-cierre">
              <div>
                <h2>{t("asistentes_crear_titulo")}</h2>
                <p>{t("asistentes_crear_texto")}</p>
              </div>
              <Link className="asist-btn asist-btn-pri" href="/registrar?next=/crear">
                {t("asistentes_crear_boton")}
              </Link>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
