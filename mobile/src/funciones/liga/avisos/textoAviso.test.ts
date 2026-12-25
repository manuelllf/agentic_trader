import { describe, expect, it } from "vitest";
import leagueEs from "@vennett/textos/messages/es/league.json";
import leagueEn from "@vennett/textos/messages/en/league.json";
import type { AvisoApp } from "../consultas/avisos";
import { textoAviso } from "./textoAviso";

const t = (clave: string) => clave;

function traductor(catalogo: Record<string, string>) {
  return (clave: string, valores?: Record<string, string | number>) =>
    (catalogo[clave] ?? clave).replace(/\{\w+\}/g, (m) => {
      const k = m.slice(1, -1);
      return valores?.[k] != null ? String(valores[k]) : m;
    });
}
const tEs = traductor(leagueEs as Record<string, string>);
const tEn = traductor(leagueEn as Record<string, string>);

function aviso(tipo: string, datos: Record<string, unknown>): AvisoApp {
  return {
    id: 1,
    tipo,
    creado: "2026-12-20T12:00:00Z",
    caduca: "2027-01-01T00:00:00Z",
    leido: false,
    datos,
  };
}

describe("textoAviso resumen_semanal", () => {
  it("lleva a Mis estrategias, como el resto de avisos de cartera", () => {
    const texto = textoAviso(
      aviso("resumen_semanal", { numero: 12, rentabilidad: "1.5", sp: "0.5", puesto_general: 3 }),
      t,
      "es",
    );
    expect(texto?.ir).toBe("cartera");
  });
});

describe("textoAviso avisos sin datos completos (filas antiguas)", () => {
  const caduca = "2026-12-28T14:00:00Z";
  it("cartera lista con solo caduca se muestra en es y en", () => {
    const a: AvisoApp = { ...aviso("cartera_lista", { jornada_id: 14 }), caduca };
    expect(textoAviso(a, tEs, "es", "Europe/Madrid")?.titulo).toBe("Cartera lista");
    expect(textoAviso(a, tEs, "es", "Europe/Madrid")?.texto).toBe(
      "Puedes cambiarla hasta el 28 de diciembre a las 15:00.",
    );
    expect(textoAviso(a, tEn, "en", "Europe/Madrid")?.titulo).toBe("Portfolio ready");
    expect(textoAviso(a, tEn, "en", "Europe/Madrid")?.texto).toBe(
      "You can change it until December 28 at 15:00.",
    );
  });
  it("cartera lista con cambios y solo caduca en es y en", () => {
    const a: AvisoApp = {
      ...aviso("cartera_lista", { jornada_id: 14, entran: ["XOM"], salen: ["AAPL"] }),
      caduca,
    };
    expect(textoAviso(a, tEs, "es", "Europe/Madrid")?.texto).toBe(
      "Entra XOM y sale AAPL. Puedes cambiarla hasta el 28 de diciembre a las 15:00.",
    );
    expect(textoAviso(a, tEn, "en", "Europe/Madrid")?.texto).toBe(
      "XOM comes in and AAPL goes out. You can change it until December 28 at 15:00.",
    );
  });
  it("cambios que cierran con solo caduca pasa la hora y no deja {hora}", () => {
    const a: AvisoApp = { ...aviso("cambios_cierran", { jornada_id: 14 }), caduca };
    expect(textoAviso(a, tEs, "es", "Europe/Madrid")?.titulo).toBe("Quedan 60 minutos");
    expect(textoAviso(a, tEs, "es", "Europe/Madrid")?.texto).toBe(
      "Para cambiar tu cartera antes de las 15:00.",
    );
    expect(textoAviso(a, tEn, "en", "Europe/Madrid")?.texto).toBe(
      "Change your portfolio before 15:00.",
    );
    const conCierra = aviso("cambios_cierran", { jornada_id: 14, cierra: caduca });
    expect(textoAviso(conCierra, tEs, "es", "Europe/Madrid")?.texto).not.toContain("{hora}");
    expect(textoAviso(conCierra, tEn, "en", "Europe/Madrid")?.texto).not.toContain("{hora}");
  });
  it("sin cierra ni caduca devuelve null, como antes", () => {
    expect(textoAviso({ ...aviso("cartera_lista", {}), caduca: "" }, tEs, "es")).toBeNull();
    expect(textoAviso({ ...aviso("cambios_cierran", {}), caduca: "" }, tEs, "es")).toBeNull();
  });
  it("primer resultado e informe usan estrategia si falta nombre", () => {
    const datos = { numero: 1, estrategia: "Foso de calidad", rentabilidad: "1.50", sp: "0.90" };
    expect(textoAviso(aviso("primer_resultado", datos), tEs, "es")?.texto).toBe(
      "Foso de calidad: +1,5\u00A0% frente al +0,9\u00A0% del S&P 500.",
    );
    expect(textoAviso(aviso("primer_resultado", datos), tEn, "en")?.texto).toBe(
      "Foso de calidad: +1.5\u00A0% vs the S&P 500's +0.9\u00A0%.",
    );
    expect(textoAviso(aviso("informe_tres_meses", datos), tEs, "es")?.titulo).toBe(
      "Tres meses con Foso de calidad",
    );
    expect(textoAviso(aviso("informe_tres_meses", datos), tEn, "en")?.titulo).toBe(
      "Three months with Foso de calidad",
    );
  });
  it("con estrategia nula no rompe", () => {
    const datos = { numero: 1, estrategia: null, nombre: null, rentabilidad: "1.50", sp: "0.90" };
    expect(() => textoAviso(aviso("primer_resultado", datos), tEs, "es")).not.toThrow();
    expect(textoAviso(aviso("primer_resultado", datos), tEs, "es")?.texto).toContain("+1,5");
  });
});
