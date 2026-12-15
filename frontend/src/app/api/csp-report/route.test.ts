import { afterEach, describe, expect, it, vi } from "vitest";
import { extraerAvisos, POST } from "./route";

describe("informes de la CSP", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lee el formato antiguo y el de la Reporting API", () => {
    const antiguo = extraerAvisos({ "csp-report": { "effective-directive": "script-src", "blocked-uri": "inline" } });
    const nuevo = extraerAvisos([{ body: { effectiveDirective: "img-src", blockedURL: "https://x.test/a.png" } }]);
    expect(antiguo[0]).toMatchObject({ directiva: "script-src", bloqueado: "inline" });
    expect(nuevo[0]).toMatchObject({ directiva: "img-src", bloqueado: "https://x.test/a.png" });
  });

  it("registra el aviso y responde 204", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const r = await POST(new Request("https://vennett.app/api/csp-report", { method: "POST", body: JSON.stringify({ "csp-report": { "violated-directive": "style-src" } }) }));
    expect(r.status).toBe(204);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("csp_violacion"));
  });

  it("ignora cuerpos enormes o que no son JSON", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect((await POST(new Request("https://vennett.app/x", { method: "POST", body: "no json" }))).status).toBe(204);
    expect((await POST(new Request("https://vennett.app/x", { method: "POST", body: "a".repeat(9000) }))).status).toBe(204);
    expect(log).not.toHaveBeenCalled();
  });
});
