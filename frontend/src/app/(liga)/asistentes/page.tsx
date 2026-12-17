import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "@/components/Enlace";
import { metadataCompartir } from "@/lib/sitio";
import { asistentesMcpHabilitado } from "../cuenta/asistentes/habilitado";
import { ORDEN_PROVEEDORES, PROVEEDORES, URL_MCP } from "../cuenta/asistentes/proveedores";
import { CapturaAsistente } from "./CapturaAsistente";
import { ConversacionEjemplo, type ConversacionEjemploDatos } from "./ConversacionEjemplo";
import { GuiaAsistentes, type GuiaProveedor } from "./GuiaAsistentes";
import "./asistentes.css";

// Pendientes de capturas reales: al tenerlas, se pasa aquí su ruta pública.
const CAPTURA_PORTATIL: string | undefined = undefined;
const CAPTURA_MOVIL: string | undefined = undefined;

const LIMITES = [
  ["asistentes_limites_leer_titulo", "asistentes_limites_leer_texto"],
  ["asistentes_limites_escribir_titulo", "asistentes_limites_escribir_texto"],
  ["asistentes_limites_no_hacer_titulo", "asistentes_limites_no_hacer_texto"],
  ["asistentes_limites_no_ver_titulo", "asistentes_limites_no_ver_texto"],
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
] as const;

export async function generateMetadata() {
  if (!asistentesMcpHabilitado()) notFound();
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({
    titulo: t("asistentes_meta_titulo"),
    descripcion: t("asistentes_meta_descripcion"),
    idioma,
    ruta: "/asistentes",
  });
}

export default async function AsistentesPagina() {
  if (!asistentesMcpHabilitado()) notFound();
  const t = await getTranslations();

  const conversaciones: ConversacionEjemploDatos[] = [
    {
      id: "resultados",
      etiqueta: t("asistentes_ejemplo_resultados_tab"),
      pregunta: t("asistentes_ejemplo_resultados_pregunta"),
      respuesta: [t("asistentes_ejemplo_resultados_respuesta_1"), t("asistentes_ejemplo_resultados_respuesta_2")],
    },
    {
      id: "posiciones",
      etiqueta: t("asistentes_ejemplo_posiciones_tab"),
      pregunta: t("asistentes_ejemplo_posiciones_pregunta"),
      respuesta: [t("asistentes_ejemplo_posiciones_respuesta_1"), t("asistentes_ejemplo_posiciones_respuesta_2")],
    },
    {
      id: "borrador",
      etiqueta: t("asistentes_ejemplo_borrador_tab"),
      pregunta: t("asistentes_ejemplo_borrador_pregunta"),
      respuesta: [t("asistentes_ejemplo_borrador_respuesta_1"), t("asistentes_ejemplo_borrador_respuesta_2")],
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

  return (
    <main className="scroll lv-pagina pg-pagina asist-pagina">
      <div className="asist-hoja">
        <section className="asist-sec asist-hero">
          <div className="asist-wrap asist-hero-grid">
            <div>
              <h1>{t("asistentes_titulo")}</h1>
              <p className="asist-lead">{t("asistentes_bajada")}</p>
              <div className="asist-hero-ctas">
                <a className="asist-btn asist-btn-pri" href="#conectar">{t("asistentes_cta_conectar")}</a>
                <a className="asist-btn asist-btn-sec" href="#permisos">{t("asistentes_cta_permisos")}</a>
              </div>
            </div>
            <ConversacionEjemplo
              etiqueta={t("asistentes_ejemplo_etiqueta")}
              ariaTema={t("asistentes_ejemplo_aria")}
              conversaciones={conversaciones}
            />
          </div>
        </section>

        <section className="asist-sec asist-sand" id="cuenta-vista">
          <div className="asist-wrap">
            <div className="asist-sec-head">
              <h2>{t("asistentes_cuenta_titulo")}</h2>
              <p>{t("asistentes_cuenta_texto")}</p>
              <Link className="asist-btn asist-btn-sec asist-btn-sm asist-cuenta-cta" href="/cuenta/asistentes">
                {t("asistentes_cuenta_enlace")}
              </Link>
            </div>
            <div className="asist-capturas">
              <CapturaAsistente
                tipo="portatil"
                src={CAPTURA_PORTATIL}
                alt={t("asistentes_captura_portatil")}
                etiqueta={t("asistentes_captura_portatil")}
                pendiente={t("asistentes_captura_pendiente")}
              />
              <CapturaAsistente
                tipo="movil"
                src={CAPTURA_MOVIL}
                alt={t("asistentes_captura_movil")}
                etiqueta={t("asistentes_captura_movil")}
                pendiente={t("asistentes_captura_pendiente")}
              />
            </div>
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
            <ul className="asist-preguntas">
              {PREGUNTAS.map((clave) => (
                <li key={clave}>{t(clave)}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="asist-sec asist-sand" id="faq">
          <div className="asist-wrap">
            <div className="asist-sec-head">
              <h2>{t("asistentes_faq_titulo")}</h2>
            </div>
            <dl className="asist-limites">
              {FAQ.map(([titulo, texto]) => (
                <div key={titulo} className="asist-lim-fila">
                  <dt>{t(titulo)}</dt>
                  <dd>{t(texto)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="asist-sec asist-sand" id="conectar">
          <div className="asist-wrap">
            <div className="asist-sec-head">
              <h2>{t("asistentes_guia_titulo")}</h2>
              <p>{t("asistentes_guia_intro")}</p>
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
              }}
            />
            <p className="asist-guia-extra">{t("asistentes_guia_extra")}</p>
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
