import { getTranslations } from "next-intl/server";
import { MensajesCliente } from "@/i18n/MensajesCliente";
import { metadataSinIndexar } from "@/lib/sitio";

export async function generateMetadata() {
  const t = await getTranslations();
  return metadataSinIndexar(`${t("auth_oauth_titulo")} · Vennett`);
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <MensajesCliente ambito="auth">{children}</MensajesCliente>;
}
