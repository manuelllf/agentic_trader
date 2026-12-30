import { beforeEach, describe, expect, it, vi } from "vitest";
import { reiniciarLimites } from "@/lib/mcp/guardas";

const estado = vi.hoisted(() => ({ intentos: 0 }));

vi.mock("@/lib/mcp/servidorPersonal", () => ({
  crearServidorPersonal: () => {
    estado.intentos += 1;
    if (estado.intentos === 1) throw new Error("fallo de carga");
    return async () => new Response("ok");
  },
}));

import { POST } from "./route";

const pedir = () =>
  POST(
    new Request("https://vennett.app/api/mcp/me", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    }),
  );

describe("MCP personal: reintento tras un fallo de carga", () => {
  beforeEach(() => {
    reiniciarLimites();
    estado.intentos = 0;
    vi.stubEnv("MCP_PERSONAL_ENABLED", "true");
  });

  it("un fallo al cargar no se queda guardado: la siguiente petición reintenta", async () => {
    await expect(pedir()).rejects.toThrow("fallo de carga");
    const respuesta = await pedir();
    expect(respuesta.status).toBe(200);
    expect(await respuesta.text()).toBe("ok");
    expect(estado.intentos).toBe(2);
  });
});
