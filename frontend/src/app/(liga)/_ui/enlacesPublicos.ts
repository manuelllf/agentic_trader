// Menú y pie de la web pública: una sola fuente para la cabecera y el pie de todas las páginas públicas.
import type { Locale } from "@/i18n/locale";
import { quitarIdioma, rutaEnIdioma } from "@/i18n/rutas";
import { ORDEN_ESTILOS } from "@/lib/liga/portada";
import { GUIAS } from "../aprender/guias";
import { ESTRATEGIAS_CASA } from "../estrategias/casas";
import { slugDeEstilo } from "../estrategias/estilos";
import { asistentesMcpHabilitado } from "../cuenta/asistentes/habilitado";
import { CASA } from "./casa";

export type EnlacePublico = { ruta: string; etiqueta: string; traducir: boolean };
export type GrupoPie = { clave: string; enlaces: EnlacePublico[] };

/** Las entradas del menú, en orden. La ruta del Boletín sigue siendo `/blog`. */
export const MENU_PUBLICO = [
  { id: "inicio", ruta: "/", etiqueta: "publico_nav_inicio" },
  { id: "estrategias", ruta: "/estrategias", etiqueta: "publico_nav_estrategias" },
  { id: "clasificacion", ruta: "/liga", etiqueta: "publico_nav_clasificacion" },
  { id: "aprender", ruta: "/aprender", etiqueta: "publico_nav_aprender" },
  { id: "boletin", ruta: "/blog", etiqueta: "publico_nav_boletin" },
  { id: "criptico", ruta: "/criptico", etiqueta: "publico_nav_criptico" },
  { id: "calculadoras", ruta: "/calculadoras", etiqueta: "publico_nav_calculadoras" },
  { id: "pantallas", ruta: "/screener", etiqueta: "publico_nav_pantallas" },
] as const;

export type SeccionPublica = (typeof MENU_PUBLICO)[number]["id"];

/** La ruta en el idioma pedido. Solo lleva `/en` quien tiene versión inglesa: las páginas de la app no, y darían 404. */
export function hrefPublico(ruta: string, idioma: Locale): string {
  return rutaEnIdioma(ruta, idioma);
}

/** Enlace a Crear pasando por el registro, igual para la portada y las páginas públicas. */
export function hrefCrear(idioma: Locale): string {
  return hrefPublico("/registrar?next=/crear", idioma);
}

export function hrefCrearConEstilo(claveEstilo: string, idioma: Locale): string {
  return hrefPublico(`/registrar?next=${encodeURIComponent(`/crear?estilo=${claveEstilo}`)}`, idioma);
}

/** La sección del menú a la que pertenece la ruta, o null si no es de ninguna (Quiénes somos, Legal...). */
export function seccionActiva(pathname: string): SeccionPublica | null {
  const base = quitarIdioma(pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname);
  if (base === "/") return "inicio";
  const seccion = MENU_PUBLICO.find((m) => m.ruta !== "/" && (base === m.ruta || base.startsWith(`${m.ruta}/`)));
  return seccion?.id ?? null;
}

const enlace = (ruta: string, etiqueta: string, traducir = true): EnlacePublico => ({ ruta, etiqueta, traducir });

/** Los cuatro grupos del pie. `etiqueta` es una clave de texto, salvo en los nombres propios (`traducir: false`). */
export function gruposPie(conActivos = true, conMcp = asistentesMcpHabilitado()): GrupoPie[] {
  const calculadoras = [
    enlace("/calculadoras/interes-compuesto", "publico_calc_interes"),
    enlace("/calculadoras/ahorro-mensual-objetivo", "publico_calc_ahorro"),
    enlace("/calculadoras/fire", "publico_calc_fire"),
    enlace("/calculadoras/comisiones-fondos", "publico_calc_comisiones"),
    enlace("/calculadoras/rentabilidad-anualizada", "publico_calc_rentabilidad"),
    ...(conActivos ? [enlace("/calculadoras/activos", "publico_calc_activos")] : []),
  ];
  return [
    { clave: "publico_pie_grupo_vennett", enlaces: [
      enlace("/", "publico_nav_inicio"),
      enlace("/estrategias", "publico_nav_estrategias"),
      enlace("/liga", "publico_nav_clasificacion"),
      enlace("/screener", "publico_nav_pantallas"),
      enlace("/privadas", "publico_pie_privadas"),
      ...(conMcp ? [enlace("/mcp", "publico_pie_servidor_mcp")] : []),
      enlace("/quienes-somos", "publico_pie_quienes"),
      enlace("/politica-editorial", "publico_pie_politica"),
      enlace("/contacto", "publico_pie_contacto"),
    ] },
    { clave: "publico_pie_grupo_estrategias", enlaces: [
      ...ESTRATEGIAS_CASA.map((e) => enlace(`/estrategias/${e.slug}`, CASA[e.clave].nombre, false)),
      ...ORDEN_ESTILOS.map((clave) => enlace(`/estrategias/${slugDeEstilo(clave)}`, `builder_style_${clave}_titulo`)),
    ] },
    { clave: "publico_pie_grupo_aprender", enlaces: [
      enlace("/aprender", "publico_pie_primer_mes"),
      enlace(`/aprender/${GUIAS[0].slug}`, "publico_pie_que_es"),
      enlace("/como-funciona", "publico_pie_como_funciona"),
      enlace("/blog", "publico_nav_boletin"),
      enlace("/criptico", "publico_nav_criptico"),
      enlace("/criptico/archivo", "publico_pie_archivo"),
    ] },
    { clave: "publico_pie_grupo_calculadoras", enlaces: calculadoras },
  ];
}

export const GRUPOS_PIE: GrupoPie[] = gruposPie(true);

export const ENLACES_LEGALES: EnlacePublico[] = [
  enlace("/legal/terminos", "publico_legal_terminos"),
  enlace("/legal/privacidad", "publico_legal_privacidad"),
  enlace("/legal/cookies", "publico_legal_cookies"),
  enlace("/legal/aviso", "publico_legal_aviso"),
];

const PAGINAS_CON_MARCO = /^\/(como-funciona|quienes-somos|politica-editorial|contacto|estrategias|aprender|legal|calculadoras|screener|mcp)(\/|$)/;

/** Si la ruta es una página de la liga con la cabecera y el pie públicos (el resto de la liga es la app). */
export function conMarcoPublico(pathname: string): boolean {
  return PAGINAS_CON_MARCO.test(quitarIdioma(pathname));
}

/** La clasificación es de la app con sesión; sin ella lleva la cabecera pública en móvil y tableta. */
export function esClasificacion(pathname: string): boolean {
  return quitarIdioma(pathname).replace(/\/+$/, "") === "/liga";
}
