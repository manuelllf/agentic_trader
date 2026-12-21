import { beforeEach, describe, expect, it, vi } from "vitest";
import { leerPublicado } from "@/lib/blog/publico";
import { metadataBlog } from "./paginas";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/blog/publico", async orig => ({
  ...(await orig<typeof import("@/lib/blog/publico")>()),
  leerPublicado: vi.fn(),
}));

const articulo = {
  slug: "prueba", titulo: "Título", resumen: "Resumen del artículo.", cuerpo: "Cuerpo.",
  publicado_en: "2026-12-01T10:00:00Z", palabras: 200,
};

beforeEach(() => {
  vi.mocked(leerPublicado).mockReset();
});

describe("metadataBlog", () => {
  it("con pareja en el otro idioma, x-default es la URL inglesa", async () => {
    vi.mocked(leerPublicado).mockResolvedValue(articulo);
    const meta = await metadataBlog("es", "prueba");
    expect(meta.alternates?.languages).toEqual({
      es: "https://vennett.app/blog/prueba",
      en: "https://vennett.app/en/blog/prueba",
      "x-default": "https://vennett.app/en/blog/prueba",
    });
  });

  it("sin pareja en el otro idioma, no emite languages", async () => {
    vi.mocked(leerPublicado).mockImplementation(async (_slug, idioma) => idioma === "es" ? articulo : null);
    const meta = await metadataBlog("es", "prueba");
    expect(meta.alternates?.languages).toBeUndefined();
  });
});
