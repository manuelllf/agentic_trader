import { getLocale, getTranslations } from "next-intl/server";
import { MensajesCliente } from "@/i18n/MensajesCliente";
import { metadataCompartir } from "@/lib/sitio";
import { ProveedorHojaCuenta } from "../cuenta/HojaCuenta";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({
    titulo: `${t("league_titulo")} · Vennett`, descripcion: t("meta_liga_descripcion"), idioma, ruta: "/liga",
  });
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <MensajesCliente ambito="liga">
      <ProveedorHojaCuenta>{children}</ProveedorHojaCuenta>
    </MensajesCliente>
  );
}
