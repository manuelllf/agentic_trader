import { normalizeLocale } from "@/i18n/locale";
import { imagenDeCalculadora } from "../../_ui/ImagenCalculadora";

// Imagen para compartir de cada calculadora (`/calculadoras/<slug>/imagen` y `?lang=en`).
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const lang = new URL(request.url).searchParams.get("lang");
  const idioma = normalizeLocale(lang) ?? "es";
  return imagenDeCalculadora(idioma, slug);
}
