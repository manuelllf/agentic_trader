import { getLocale, getTranslations } from "next-intl/server";
import { leerCiclo } from "@/lib/aprender";
import { metadataCompartir } from "@/lib/sitio";

export async function generateMetadata() {
  const [t, idioma, ciclo] = await Promise.all([getTranslations(), getLocale(), leerCiclo()]);
  return metadataCompartir({
    titulo: `${t("premio_titulo")} · Vennett`, descripcion: t("premio_intro_texto"), idioma, ruta: "/premio",
    indexar: ciclo?.premio.visible === true,
  });
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
