import { describe, expect, it, vi } from "vitest";

async function cargar(sistema: string) {
  vi.resetModules();
  vi.doMock("react-native", () => ({ Platform: { OS: sistema } }));
  return import("./plataformaSeguimiento");
}

describe("seguimientoVisibleEn", () => {
  it("lo muestra en iOS y en web, y lo oculta en Android", async () => {
    const { seguimientoVisibleEn } = await cargar("ios");
    expect(seguimientoVisibleEn("ios")).toBe(true);
    expect(seguimientoVisibleEn("web")).toBe(true);
    expect(seguimientoVisibleEn("android")).toBe(false);
  });

  it("el flag sigue a Platform.OS en cada plataforma", async () => {
    expect((await cargar("android")).SEGUIMIENTO_VISIBLE).toBe(false);
    expect((await cargar("ios")).SEGUIMIENTO_VISIBLE).toBe(true);
    vi.doUnmock("react-native");
    vi.resetModules();
  });
});
