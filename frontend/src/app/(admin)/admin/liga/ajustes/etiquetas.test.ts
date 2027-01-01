import { describe, expect, it } from "vitest";
import es from "@vennett/textos/messages/es/admin.json";
import en from "@vennett/textos/messages/en/admin.json";
import { claveTituloAjuste } from "./etiquetas";

describe("claveTituloAjuste", () => {
  it.each([
    ["calculadora.activos.activa", "admin_setting_assets_calculator_title", "admin_setting_assets_calculator_help"],
    ["procesos.precios.auto", "admin_setting_auto_prices_title", "admin_setting_auto_prices_help"],
    ["procesos.indexnow.auto", "admin_setting_auto_indexnow_title", "admin_setting_auto_indexnow_help"],
    ["ia.portada.activo", "admin_setting_ai_home_title", "admin_setting_ai_home_help"],
    ["ia.tope_portada_usd", "admin_setting_ai_home_cap_title", "admin_setting_ai_home_cap_help"],
  ])("resuelve título y ayuda en es y en para %s", (clave, titulo, ayuda) => {
    expect(claveTituloAjuste(clave)).toBe(titulo);
    expect(es[titulo as keyof typeof es]).toBeTruthy();
    expect(es[ayuda as keyof typeof es]).toBeTruthy();
    expect(en[titulo as keyof typeof en]).toBeTruthy();
    expect(en[ayuda as keyof typeof en]).toBeTruthy();
  });
});
