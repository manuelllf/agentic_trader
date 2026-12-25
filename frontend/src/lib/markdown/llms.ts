import type { ArticuloResumen } from "@/lib/blog/publico";
import { URL_PUBLICA } from "@/lib/sitio";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { todasLasGuias } from "@/app/(liga)/aprender/guias";
import { calculadorasPublicadas } from "@/app/(liga)/calculadoras/catalogo";
import { ESTRATEGIAS_CASA } from "@/app/(liga)/estrategias/casas";
import { ESTILOS, slugDeEstilo } from "@/app/(liga)/estrategias/estilos";
import { rutaBlog } from "@/app/(blog)/_blog/componentes";
import type { TraductorMd } from "./traductor";

export interface DatosLlmsTxt {
  articulosEs: ArticuloResumen[];
  articulosEn: ArticuloResumen[];
  tEs: TraductorMd;
  tEn: TraductorMd;
  conActivos?: boolean;
  /** El MCP público está encendido: solo entonces se anuncia, para no apuntar a una dirección que da 404. */
  conMcp?: boolean;
  /** El MCP personal está encendido: solo entonces se enlaza su página pública. */
  conMcpPersonal?: boolean;
}

const urlEs = (ruta: string) => urlsDeIdiomas(URL_PUBLICA, ruta).es;
const urlEn = (ruta: string) => urlsDeIdiomas(URL_PUBLICA, ruta).en;

export function generarLlmsTxt({ articulosEs, articulosEn, tEs, tEn, conActivos = true, conMcp = false, conMcpPersonal = false }: DatosLlmsTxt): string {
  const guias = todasLasGuias();
  const calculadoras = calculadorasPublicadas(conActivos);

  const lineas: string[] = [
    "# Vennett",
    "",
    `> ${tEs.t("system_descripcion_app")}`,
    "",
    "Todas las calculadoras, guías y artículos del Boletín tienen versión Markdown añadiendo `.md` a su ruta, en español y en inglés (`/en/...`).",
    "",
    "## Calculadoras",
    "",
    `- [${tEs.t("calc_indice_titulo")}](${urlEs("/calculadoras")}.md): ${tEs.t("calc_indice_bajada")}`,
    ...calculadoras.map(
      (c) => `- [${tEs.t(c.claveNombre)}](${urlEs(c.ruta)}.md): ${tEs.t(c.claveTarjetaDesc)}`,
    ),
    "",
    "## Guías de Aprender",
    "",
    ...guias.map(
      (g) => `- [${tEs.t(`learn_${g.clave}_t`)}](${urlEs(`/aprender/${g.slug}`)}.md): ${tEs.t(`learn_${g.clave}_desc`)}`,
    ),
    "",
  ];

  if (conMcp) {
    lineas.push(
      "## MCP",
      "",
      `Servidor MCP público de solo lectura (Streamable HTTP, sin cuenta): ${URL_PUBLICA}/api/mcp`,
      "Herramientas: clasificación de la liga, estrategias de la casa, calculadoras, blog, guías, catálogo de reglas y comprobación de borradores de estrategia. Información educativa y simulada, no asesoramiento.",
      "",
    );
  }

  if (conMcpPersonal) {
    lineas.push(
      "## MCP personal",
      "",
      `Página del servidor MCP personal de Vennett (conectar Claude, ChatGPT, Mistral Vibe o Perplexity): ${urlEs("/mcp")} · ${urlEn("/mcp")}`,
      "",
    );
  }

  if (articulosEs.length > 0) {
    lineas.push(
      `## ${tEs.t("blog_title")}`,
      "",
      ...articulosEs.map(
        (a) => `- [${a.titulo}](${URL_PUBLICA}${rutaBlog("es", a.slug)}.md): ${a.resumen}`,
      ),
      "",
    );
  }

  lineas.push(
    "## English versions",
    "",
    `- [${tEn.t("calc_indice_titulo")}](${urlEn("/calculadoras")}.md): ${tEn.t("calc_indice_bajada")}`,
    ...calculadoras.map(
      (c) => `- [${tEn.t(c.claveNombre)}](${urlEn(c.ruta)}.md): ${tEn.t(c.claveTarjetaDesc)}`,
    ),
    ...guias.map(
      (g) => `- [${tEn.t(`learn_${g.clave}_t`)}](${urlEn(`/aprender/${g.slug}`)}.md): ${tEn.t(`learn_${g.clave}_desc`)}`,
    ),
    ...articulosEn.map(
      (a) => `- [${a.titulo}](${URL_PUBLICA}${rutaBlog("en", a.slug)}.md): ${a.resumen}`,
    ),
    "",
    "## Optional",
    "",
    `- [Portada](${urlEs("/")})`,
    `- [English home](${urlEn("/")})`,
    `- [Cómo funciona](${urlEs("/como-funciona")})`,
    `- [Aprender](${urlEs("/aprender")})`,
    `- [Estrategias](${urlEs("/estrategias")})`,
    ...ESTRATEGIAS_CASA.map((e) => `- [Estrategia ${e.clave}](${urlEs(`/estrategias/${e.slug}`)})`),
    ...ESTILOS.map((e) => `- [Estilo ${e.clave}](${urlEs(`/estrategias/${slugDeEstilo(e.clave)}`)})`),
    `- [Clasificación](${urlEs("/liga")})`,
    `- [${tEs.t("blog_title")}](${URL_PUBLICA}/blog)`,
    `- [${tEn.t("blog_title")} (EN)](${URL_PUBLICA}/en/blog)`,
    `- [Quiénes somos](${urlEs("/quienes-somos")})`,
    `- [Política editorial](${urlEs("/politica-editorial")})`,
    `- [Contacto](${urlEs("/contacto")})`,
    `- [Aviso legal](${urlEs("/legal/aviso")})`,
    `- [Privacidad](${urlEs("/legal/privacidad")})`,
    `- [Términos](${urlEs("/legal/terminos")})`,
    `- [Cookies](${urlEs("/legal/cookies")})`,
  );

  return `${lineas.join("\n")}\n`;
}
