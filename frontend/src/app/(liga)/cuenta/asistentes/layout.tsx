import { getTranslations } from "next-intl/server";
import { metadataSinIndexar } from "@/lib/sitio";

export async function generateMetadata() {
  const t = await getTranslations();
  return metadataSinIndexar(`${t("app_cuenta_asistentes_titulo")} · Vennett`);
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
