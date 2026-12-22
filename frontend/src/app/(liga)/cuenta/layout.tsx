import { getTranslations } from "next-intl/server";
import { MensajesCliente } from "@/i18n/MensajesCliente";
import { metadataSinIndexar } from "@/lib/sitio";
import { Lateral } from "../_ui/Lateral";

export async function generateMetadata() {
  const t = await getTranslations();
  return metadataSinIndexar(`${t("meta_cuenta_titulo")} · Vennett`);
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <MensajesCliente ambito="cuenta"><Lateral />{children}</MensajesCliente>;
}
