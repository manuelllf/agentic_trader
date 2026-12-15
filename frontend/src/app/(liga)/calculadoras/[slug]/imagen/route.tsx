import { normalizeLocale } from "@/i18n/locale";
import { activosDisponibles } from "@/lib/liga/activos";
import { imagenDeCalculadora } from "../../_ui/ImagenCalculadora";

// Imagen para compartir de cada calculadora (`/calculadoras/<slug>/imagen` y `?lang=en`).
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const lang = new URL(request.url).searchParams.get("lang");
  const idioma = normalizeLocale(lang) ?? "es";
  // Igual que la página y el .md: sin datos reales la calculadora de activos no existe.
  if (slug === "activos" && !(await activosDisponibles())) return new Response("Not found", { status: 404 });
  return imagenDeCalculadora(idioma, slug);
}
