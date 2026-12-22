import { getTranslations } from "next-intl/server";
import { MensajesCliente } from "@/i18n/MensajesCliente";
import { metadataSinIndexar } from "@/lib/sitio";
import { ProveedorHojaCuenta } from "../cuenta/HojaCuenta";
import { Lateral } from "../_ui/Lateral";

export async function generateMetadata() {
  const t = await getTranslations();
  return metadataSinIndexar(`${t("meta_mias_titulo")} · Vennett`);
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <MensajesCliente ambito="mias">
      <Lateral />
      <ProveedorHojaCuenta>{children}</ProveedorHojaCuenta>
    </MensajesCliente>
  );
}
