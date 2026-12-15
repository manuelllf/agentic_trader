import { beforeEach, describe, expect, it, vi } from "vitest";

const activosDisponibles = vi.fn();
vi.mock("@/lib/liga/activos", () => ({ activosDisponibles: () => activosDisponibles() }));
vi.mock("../../_ui/ImagenCalculadora", () => ({ imagenDeCalculadora: async () => new Response("png", { status: 200 }) }));

import { GET } from "./route";

const pedir = (slug: string) => GET(new Request(`https://vennett.app/calculadoras/${slug}/imagen`), { params: Promise.resolve({ slug }) });

beforeEach(() => activosDisponibles.mockReset());

describe("imagen para compartir de las calculadoras", () => {
  it("la de activos da 404 mientras no haya datos reales, como la página y el .md", async () => {
    activosDisponibles.mockResolvedValue(false);
    expect((await pedir("activos")).status).toBe(404);
  });
  it("la de activos sale cuando hay datos y las demás no consultan nada", async () => {
    activosDisponibles.mockResolvedValue(true);
    expect((await pedir("activos")).status).toBe(200);
    activosDisponibles.mockClear();
    expect((await pedir("fire")).status).toBe(200);
    expect(activosDisponibles).not.toHaveBeenCalled();
  });
});
