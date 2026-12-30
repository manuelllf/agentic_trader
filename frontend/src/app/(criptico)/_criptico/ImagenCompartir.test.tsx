import { beforeEach, describe, expect, it, vi } from "vitest";
import { leerPublicado } from "@/lib/criptico/publico";
import { fechaMadrid } from "@/lib/criptico/reloj";

vi.mock("next/og", () => ({
  ImageResponse: class MockImageResponse {
    opciones: Record<string, unknown>;
    constructor(_elemento: unknown, opciones: Record<string, unknown>) {
      this.opciones = opciones;
    }
  },
}));

vi.mock("@/lib/criptico/publico", () => ({ leerPublicado: vi.fn() }));

vi.mock("@/i18n/messages", () => ({
  loadMessages: vi.fn(async () => ({ cr_imagen_numero: "Acertijo {numero}" })),
}));

import { imagenDeAcertijo } from "./ImagenCompartir";

type RespuestaImagen = { opciones: { headers?: Record<string, string> } };

function entregaCon(fecha: string) {
  return {
    acertijo: {
      id: 7, idioma: "es", numero: 7, fecha, nivel: "facil",
      pista: [{ texto: "Pista de ejemplo", papel: null }],
      longitud: 9, ayudas: { def: "d", ind: "i", mat: "m" }, media: null, n_media: null,
    },
  };
}

describe("imagenDeAcertijo: caché de la imagen para compartir", () => {
  beforeEach(() => vi.clearAllMocks());

  it("un acertijo pasado se puede guardar en la CDN un día", async () => {
    vi.mocked(leerPublicado).mockResolvedValue(entregaCon("2020-01-01") as never);
    const respuesta = (await imagenDeAcertijo("es", "7")) as unknown as RespuestaImagen;
    expect(respuesta.opciones.headers?.["Cache-Control"]).toContain("s-maxage=86400");
  });

  it("el de hoy no lleva caché compartida", async () => {
    vi.mocked(leerPublicado).mockResolvedValue(entregaCon(fechaMadrid()) as never);
    const respuesta = (await imagenDeAcertijo("es", "7")) as unknown as RespuestaImagen;
    expect(respuesta.opciones.headers?.["Cache-Control"]).toBeUndefined();
  });
});
