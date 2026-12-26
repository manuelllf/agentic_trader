import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { anotarProcedenciaSilencioso, destinoTrasEntrar, falloReintentable, procedenciaApp } from "./acceso";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

describe("destino tras entrar", () => {
  it("lleva a Crear cuando la cuenta no tiene estrategias", async () => {
    expect(await destinoTrasEntrar(async () => ({ data: [] }))).toBe("/crear");
  });

  it("mantiene Liga cuando la cuenta ya tiene estrategias", async () => {
    expect(await destinoTrasEntrar(async () => ({ data: [{ id: "e1" }] }))).toBe("/liga");
  });

  it("cae a Liga si la lectura falla o no devuelve una lista", async () => {
    expect(await destinoTrasEntrar(async () => { throw new Error("sin red"); })).toBe("/liga");
    expect(await destinoTrasEntrar(async () => ({ data: "Sin conexión" }))).toBe("/liga");
  });
});

describe("procedencia de la app", () => {
  it("manda plataforma e idioma en iOS y Android", () => {
    expect(procedenciaApp("ios", "es")).toEqual({ plataforma: "ios", idioma: "es" });
    expect(procedenciaApp("android", "en")).toEqual({ plataforma: "android", idioma: "en" });
    expect(procedenciaApp("ios", "en-US")).toEqual({ plataforma: "ios", idioma: "en" });
    expect(procedenciaApp("android", "ES")).toEqual({ plataforma: "android", idioma: "es" });
  });

  it("no manda nada fuera de iOS y Android", () => {
    expect(procedenciaApp("web", "es")).toBeNull();
  });

  it("anota una vez y en silencio si el envío falla", async () => {
    const enviar = vi.fn(async () => ({ ok: true }));
    await anotarProcedenciaSilencioso(enviar, { plataforma: "ios", idioma: "es" });
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar).toHaveBeenCalledWith({ plataforma: "ios", idioma: "es" });

    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fallo = vi.fn(async () => { throw new Error("sin red"); });
    await expect(anotarProcedenciaSilencioso(fallo, { plataforma: "android", idioma: "en" })).resolves.toBeUndefined();
    expect(aviso).toHaveBeenCalledTimes(1);
    aviso.mockRestore();
  });

  it("sin cuerpo no envía nada", async () => {
    const enviar = vi.fn(async () => ({ ok: true }));
    await anotarProcedenciaSilencioso(enviar, null);
    expect(enviar).not.toHaveBeenCalled();
  });

  it("correo, Google y Apple quedan conectados y sin referente ni utm", () => {
    const codigo = readFileSync(join(process.cwd(), "src/funciones/acceso/consultas/acceso.ts"), "utf8");
    expect(codigo).toContain('"/liga/yo/procedencia"');
    expect(codigo).toContain("procedencia");
    expect(codigo).not.toContain("referente");
    expect(codigo).not.toContain("utm_");
    expect(codigo).not.toContain("ruta:");
  });
});

function errorCon(nombre: string, status: number, code?: string) {
  return Object.assign(new Error("fallo"), { name: nombre, status, code });
}

describe("falloReintentable (enlace al correo)", () => {
  it("la red caída y el 5xx del proveedor sí son reintentables", () => {
    expect(falloReintentable(errorCon("AuthRetryableFetchError", 0))).toBe(true);
    expect(falloReintentable(errorCon("AuthRetryableFetchError", 503))).toBe(true);
    expect(falloReintentable(errorCon("AuthApiError", 500))).toBe(true);
    expect(falloReintentable(new Error("sin red"))).toBe(true);
    expect(falloReintentable(undefined)).toBe(true);
  });

  it("cuenta inexistente o límite de envíos responden igual que un éxito", () => {
    expect(falloReintentable(errorCon("AuthApiError", 403, "signup_disabled"))).toBe(false);
    expect(falloReintentable(errorCon("AuthApiError", 429, "over_email_send_rate_limit"))).toBe(false);
    expect(falloReintentable(errorCon("AuthApiError", 422, "email_address_invalid"))).toBe(false);
  });
});
