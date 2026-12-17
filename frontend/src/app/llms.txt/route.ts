import { NextResponse } from "next/server";
import { listarPublicados } from "@/lib/blog/publico";
import { activosDisponibles } from "@/lib/liga/activos";
import { generarLlmsTxt } from "@/lib/markdown/llms";
import { traductorMarkdown } from "@/lib/markdown/traductor";

// Se genera por petición: la compilación no tiene API. La caché de las llamadas dura cinco minutos.
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const [articulosEs, articulosEn, tEs, tEn, conActivos] = await Promise.all([
    listarPublicados("es").catch(() => []),
    listarPublicados("en").catch(() => []),
    traductorMarkdown("es"),
    traductorMarkdown("en"),
    activosDisponibles(),
  ]);

  const cuerpo = generarLlmsTxt({
    articulosEs,
    articulosEn,
    tEs,
    tEn,
    conActivos,
    conMcp: process.env.MCP_PUBLIC_ENABLED === "true",
    conMcpPersonal: process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED === "true",
  });
  return new NextResponse(cuerpo, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
    },
  });
}
