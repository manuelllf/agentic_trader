import { getTranslations } from "next-intl/server";
import { MensajesCliente } from "@/i18n/MensajesCliente";
import { metadataSinIndexar } from "@/lib/sitio";
import { ProveedorHojaCuenta } from "../cuenta/HojaCuenta";

export async function generateMetadata() {
  const t = await getTranslations();
  return metadataSinIndexar(`${t("meta_muestrario_titulo")} · Vennett`);
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <MensajesCliente ambito="muestrario">
      <ProveedorHojaCuenta>{children}</ProveedorHojaCuenta>
    </MensajesCliente>
  );
}
