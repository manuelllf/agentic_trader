import { getTranslations } from "next-intl/server";
import { metadataSinIndexar } from "@/lib/sitio";
import { MarcoPrivadas } from "./MarcoPrivadas";

export async function generateMetadata() {
  const t = await getTranslations();
  return metadataSinIndexar(`${t("meta_privadas_titulo")} · Vennett`);
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <MarcoPrivadas>{children}</MarcoPrivadas>;
}
