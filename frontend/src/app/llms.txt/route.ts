import { NextResponse } from "next/server";
import { listarPublicados } from "@/lib/blog/publico";
import { generarLlmsTxt } from "@/lib/markdown/llms";
import { traductorMarkdown } from "@/lib/markdown/traductor";

// Se genera por petición: la compilación no tiene API. La caché de las llamadas dura cinco minutos.
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const [articulosEs, articulosEn, tEs, tEn] = await Promise.all([
    listarPublicados("es").catch(() => []),
    listarPublicados("en").catch(() => []),
    traductorMarkdown("es"),
    traductorMarkdown("en"),
  ]);

  const cuerpo = generarLlmsTxt({ articulosEs, articulosEn, tEs, tEn });
  return new NextResponse(cuerpo, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
    },
  });
}
