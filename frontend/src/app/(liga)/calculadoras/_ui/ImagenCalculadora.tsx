import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import type { Locale } from "@/i18n/locale";
import { loadMessages } from "@/i18n/messages";
import { TRAZOS_MARCA } from "../../_ui/Marca";
import { calculadoraPorSlug } from "../catalogo";

const CACHE_IMAGEN = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

// Imagen para compartir de cada calculadora (1200x630), siguiendo el patrón de /blog/[slug]/imagen.
export async function imagenDeCalculadora(idioma: Locale, slug: string) {
  const calc = calculadoraPorSlug(slug);
  if (!calc) notFound();
  const mensajes = (await loadMessages(idioma, "public")) as Record<string, string>;
  const titulo = mensajes[calc.claveH1] ?? calc.slug;
  const descripcion = mensajes[calc.claveTarjetaDesc] ?? "";
  const subtitulo = mensajes.calc_og_subtitulo ?? "";
  const pie = mensajes.calc_tarjeta_pie ?? "";

  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        background: "#052826",
        color: "#EEF6F5",
        padding: "56px 64px",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <svg viewBox="-2 38 999 210" width="190" height="40">
          <path d={TRAZOS_MARCA[0]} fill="#FFFFFF" />
          <path d={TRAZOS_MARCA[1]} fill="#FFFFFF" />
          <path d={TRAZOS_MARCA[2]} fill="#5CC98A" />
        </svg>
        <div style={{ display: "flex", fontSize: 26, fontWeight: 600, color: "#8FB9B4" }}>
          {subtitulo}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", fontSize: 64, lineHeight: 1.1, fontWeight: 700, color: "#FFFFFF" }}>
          {titulo}
        </div>
        <div style={{ display: "flex", fontSize: 28, lineHeight: 1.35, color: "#B5C7C5" }}>
          {descripcion}
        </div>
      </div>

      <div style={{ display: "flex", fontSize: 22, fontWeight: 500, color: "#8FB9B4" }}>
        {pie}
      </div>
    </div>,
    { width: 1200, height: 630, headers: { "Cache-Control": CACHE_IMAGEN } },
  );
}
