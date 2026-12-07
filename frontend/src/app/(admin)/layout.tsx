import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { Geist } from "next/font/google";
import { normalizeLocale } from "@/i18n/locale";
import { loadMessages } from "@/i18n/messages";
import PwaInstall from "@/components/PwaInstall";
import { textosInstalar } from "@/components/pwaTextos";
import "./admin.css";

// Las salas conservan su aspecto oscuro de siempre y su propia app instalable (/admin).
const geistSans = Geist({ subsets: ["latin"], weight: "variable", variable: "--font-geist-sans" });

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  return {
  title: t("admin_layout_title"),
  description: t("admin_layout_description"),
  manifest: `/api/i18n/manifest?scope=admin&locale=${locale}`,
  appleWebApp: { capable: true, statusBarStyle: "default", title: t("admin_layout_manifest_title") },
  robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  themeColor: "#0A0A0A",
};

// Fraunces (firma en itálica de cada sala) por Google Fonts directo, no next/font: el
// self-hosting solo entregaba una instancia estática y la "j" salía sin su gancho.
const FRAUNCES = "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400;"
  + "0,9..144,500;0,9..144,600;1,9..144,500&display=swap";

export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const locale = normalizeLocale(await getLocale()) ?? "es";
  const [messages, textos] = await Promise.all([loadMessages(locale, "all"), textosInstalar()]);
  return (
    <div className={`${geistSans.variable} salas`}>
      <link rel="stylesheet" href={FRAUNCES} precedence="default" />
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="America/New_York">
        {children}
        <PwaInstall textos={textos} />
      </NextIntlClientProvider>
    </div>
  );
}
