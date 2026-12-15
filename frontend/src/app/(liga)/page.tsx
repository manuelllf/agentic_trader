import type { Viewport } from "next";
import { headers } from "next/headers";
import { MensajesCliente } from "@/i18n/MensajesCliente";
import { Portada } from "./_portada/Portada";
import type { ArticuloPortada } from "./_portada/Secciones";
import { getLocale, getTranslations } from "next-intl/server";
import { estadoCriptico } from "@/lib/criptico/estado";
import type { Idioma } from "@/lib/criptico/tipos";
import { escaparJsonLd, listarPublicados } from "@/lib/blog/publico";
import { leerPortadaDemo } from "@/lib/liga/portada";
import { PERFILES_PUBLICOS, URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { activosDisponibles } from "@/lib/liga/activos";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({ titulo: t("portada_meta_titulo"), descripcion: t("portada_meta_descripcion"), idioma, ruta: "/" });
}

// Se repite el viewport raíz porque esta exportación lo sustituye.
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F9F8" },
    { media: "(prefers-color-scheme: dark)", color: "#061110" },
  ],
};

// Los últimos tres artículos del boletín; si la API falla o no hay ninguno, la sección no sale.
async function ultimosArticulos(idioma: Idioma): Promise<ArticuloPortada[]> {
  try {
    const lista = await listarPublicados(idioma);
    return lista.slice(0, 3).map((a) => ({ slug: a.slug, titulo: a.titulo, publicado_en: a.publicado_en }));
  } catch {
    return [];
  }
}

// Antes de pintar: si hay una sesión guardada, la portada espera oculta a saber si va a la liga.
const AVISO_SESION = `try{if(localStorage.getItem("liguilla-sesion"))document.documentElement.setAttribute("data-con-sesion","")}catch(e){}`;

export default async function Page() {
  const locale = await getLocale();
  const idioma: Idioma = locale === "en" ? "en" : "es";
  // El proxy firma cada petición con un nonce; el script inline lo necesita para cumplir la CSP.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const [demo, criptico, articulos, conActivos] = await Promise.all([
    leerPortadaDemo(idioma), estadoCriptico(idioma), ultimosArticulos(idioma), activosDisponibles(),
  ]);
  const datos = [
    { "@context": "https://schema.org", "@type": "WebSite", name: "Vennett", url: URL_PUBLICA, inLanguage: locale },
    { "@context": "https://schema.org", "@type": "Organization", name: "Vennett", url: URL_PUBLICA, sameAs: PERFILES_PUBLICOS },
  ];
  return <>
    <script nonce={nonce} suppressHydrationWarning>{AVISO_SESION}</script>
    <script type="application/ld+json">{escaparJsonLd(datos)}</script>
    <MensajesCliente ambito="portada">
      <Portada demo={demo} criptico={criptico} articulos={articulos} conActivos={conActivos} />
    </MensajesCliente>
  </>;
}
