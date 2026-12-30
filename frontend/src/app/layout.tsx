import type { Metadata, Viewport } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { LanguageProvider } from "@/i18n/Provider";
import { normalizeLocale } from "@/i18n/locale";
import { loadMessages } from "@/i18n/messages";
import { PANTALLAS_ARRANQUE } from "@/lib/pantallasArranque";
import { URL_PUBLICA } from "@/lib/sitio";
import AnaliticaPublica from "@/components/AnaliticaPublica";
import CapturaProcedencia from "@/components/CapturaProcedencia";
import TemaRuta from "@/components/TemaRuta";
import { SCRIPT_TEMA_RUTA } from "@/lib/temaRuta";
import { API_URL } from "@/lib/apiOrigen";
import { scriptArranquePantalla } from "@/lib/arranque";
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
  // Solo el ámbito mínimo llega al cliente desde la raíz; cada sección añade sus dominios en su layout.
  const messages = await loadMessages(locale, "shell");
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* Tema por ruta antes de pintar: lo público y los accesos, siempre en claro (lib/temaRuta). */}
        <script suppressHydrationWarning>{SCRIPT_TEMA_RUTA}</script>
        {/* La petición de la pantalla sale antes de hidratar; en otras rutas no hace nada. */}
        <script suppressHydrationWarning>{scriptArranquePantalla(API_URL)}</script>
        {PANTALLAS_ARRANQUE.map(({ ancho, alto, dpr }) => <link key={`${ancho}x${alto}`} rel="apple-touch-startup-image"
          href={`/apple-splash-${ancho}x${alto}.png`}
          media={`(device-width: ${ancho / dpr}px) and (device-height: ${alto / dpr}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`} />)}
      </head>
      <body><LanguageProvider locale={locale} messages={messages}>{children}</LanguageProvider><AnaliticaPublica /><CapturaProcedencia /><TemaRuta /></body>
    </html>
  );
}
