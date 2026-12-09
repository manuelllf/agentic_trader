import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { getLocale, getTranslations } from "next-intl/server";
import { LanguageProvider } from "@/i18n/Provider";
import { acceptLanguage, normalizeLocale } from "@/i18n/locale";
import { loadMessages } from "@/i18n/messages";
import { PANTALLAS_ARRANQUE } from "@/lib/pantallasArranque";
import { URL_PUBLICA } from "@/lib/sitio";
import AnaliticaPublica from "@/components/AnaliticaPublica";
// Aquí y no en (liga)/layout: la 404 cuelga de este layout y, si no, sale sin estilos. Todo va
// bajo .lg, así que las salas no se enteran.
import "@vennett/tokens/css/liga-tokens.css";
import "./(liga)/liga.css";

// Tipografía pública: fuente del sistema + serif editorial (definidas en CSS). Sin descarga de Google Fonts en el arranque público.

const baseMetadata: Metadata = {
  metadataBase: new URL(URL_PUBLICA),
  title: "Vennett",
  applicationName: "Vennett",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Vennett" },
  icons: {
    icon: [
      { url: "/favicon.svg?v=vennett-12", type: "image/svg+xml" },
      { url: "/favicon.ico?v=vennett-12", sizes: "32x32", type: "image/x-icon" },
      { url: "/icon-192.png?v=vennett-12", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png?v=vennett-12",
  },
};

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  // Sin openGraph aquí: cada página define el suyo, y heredar el de la portada daría su URL a todas.
  return { ...baseMetadata, description: t("system_descripcion_app"),
    manifest: `/api/i18n/manifest?locale=${locale}` };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Sin esto el móvil no da el margen inferior del sistema y la barra de pestañas queda bajo los gestos.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFFFFF" },
    { media: "(prefers-color-scheme: dark)", color: "#0E0F10" },
  ],
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const language = await getLocale();
  const locale = normalizeLocale(language) ?? "es";
  // El idioma del dispositivo solo lo usa el aviso de las páginas públicas (AvisoIdioma); no cambia la página.
  const dispositivo = acceptLanguage((await headers()).get("accept-language"));
  // Solo los dominios públicos llegan al cliente desde el layout raíz; /admin añade los suyos en su propio layout.
  const messages = await loadMessages(locale, "public");
  return (
    <html lang={locale}>
      <head>
        {PANTALLAS_ARRANQUE.map(({ ancho, alto, dpr }) => <link key={`${ancho}x${alto}`} rel="apple-touch-startup-image"
          href={`/apple-splash-${ancho}x${alto}.png`}
          media={`(device-width: ${ancho / dpr}px) and (device-height: ${alto / dpr}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`} />)}
      </head>
      <body data-idioma-dispositivo={dispositivo}><LanguageProvider locale={locale} messages={messages}>{children}</LanguageProvider><AnaliticaPublica /></body>
    </html>
  );
}
