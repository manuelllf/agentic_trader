import { describe, expect, it } from "vitest";
import { refrescarWidgets } from "./refrescar";

function espia() {
  const guardados: (string | null)[] = [];
  return { guardados, widgets: { guardar: (texto: string | null) => { guardados.push(texto); } } };
}

describe("refrescarWidgets", () => {
  it("sin sesión deja los widgets en «sin sesión» y no pide nada", async () => {
    const e = espia();
    await refrescarWidgets({ apiUrl: "http://api", token: null, widgets: e.widgets });
    expect(JSON.parse(e.guardados[0] ?? "{}")).toMatchObject({ sesion: false, estrategias: [] });
  });

  it("con sesión guarda la respuesta del servidor marcada como sesión activa", async () => {
    const e = espia();
    const pedir = (async () => new Response(JSON.stringify({ sp_semana: "1.3", estrategias: [] }), { status: 200 })) as typeof fetch;
    await refrescarWidgets({ apiUrl: "http://api", token: "t", widgets: e.widgets }, pedir);
    expect(JSON.parse(e.guardados[0] ?? "{}")).toMatchObject({ sesion: true, sp_semana: "1.3" });
  });

  it("si el servidor dice 401, pasa a «sin sesión»", async () => {
    const e = espia();
    const pedir = (async () => new Response("", { status: 401 })) as typeof fetch;
    await refrescarWidgets({ apiUrl: "http://api", token: "t", widgets: e.widgets }, pedir);
    expect(JSON.parse(e.guardados[0] ?? "{}")).toMatchObject({ sesion: false });
  });

  it("sin red no toca lo que ya había guardado", async () => {
    const e = espia();
    const pedir = (async () => { throw new TypeError("network"); }) as typeof fetch;
    await refrescarWidgets({ apiUrl: "http://api", token: "t", widgets: e.widgets }, pedir);
    expect(e.guardados).toHaveLength(0);
  });
});
