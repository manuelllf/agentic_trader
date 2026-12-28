// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TarjetaJornadas, type VistaJornadaTarjeta } from "./TarjetaJornadas";

vi.mock("next-intl", async () => {
  const [common, league, appLiga] = await Promise.all([
    import("@vennett/textos/messages/es/common.json"), import("@vennett/textos/messages/es/league.json"),
    import("@vennett/textos/messages/es/appLiga.json"),
  ]);
  const catalogo = { ...common.default, ...league.default, ...appLiga.default } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (catalogo[key] ?? key).replace(/\{\w+\}/g, (m) => String(values?.[m.slice(1, -1)] ?? m));
  return { useTranslations: () => t, useLocale: () => "es" };
});

const jornada = (parcial: Partial<VistaJornadaTarjeta>): VistaJornadaTarjeta => ({
  id: 10, numero: 10, enJuego: false, signos: Array(9).fill("0"), ganan: 0, total: 9, sp: 0,
  ...parcial,
});
const html = (jornadas: VistaJornadaTarjeta[]) =>
  renderToStaticMarkup(<TarjetaJornadas jornadas={jornadas} />);

describe("TarjetaJornadas", () => {
  it("una jornada formada que aún no empieza dice cuándo empieza, sin ganador ni marca verde", () => {
    const salida = html([jornada({ pendiente: true, diaInicio: "2026-12-28" })]);
    expect(salida).toContain("empieza el 28 de diciembre");
    expect(salida).not.toContain("en curso");
    expect(salida).not.toContain("le ganan por ahora");
    expect(salida).toContain("marca nula");
  });

  it("una jornada en curso sí dice en curso y quién va ganando", () => {
    const salida = html([jornada({ enJuego: true, ganan: 4, sp: 0.4, signos: ["+", "+", "+", "+", "0", "-", "-", "-", "0"] })]);
    expect(salida).toContain("en curso");
    expect(salida).toContain("le ganan por ahora");
    expect(salida).toContain("marca bien");
  });

  it("una cerrada con el S&P a cero no lleva marca verde", () => {
    const salida = html([jornada({ numero: 9, sp: 0 })]);
    expect(salida).toContain("cerrada");
    expect(salida).toContain("marca nula");
    expect(salida).not.toContain("marca bien");
  });
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const htmlCabecera = (jornadas: VistaJornadaTarjeta[]) =>
  renderToStaticMarkup(<TarjetaJornadas jornadas={jornadas} cabecera subtitulo={<p className="lv-sub">Jornada 10 de 10</p>} />);

describe("TarjetaJornadas con cabecera", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  it("la cifra va partida y la línea dice jornada, estado y quién ganó", () => {
    const salida = htmlCabecera([jornada({ id: 9, numero: 9, sp: 1.8, ganan: 2 })]);
    expect(salida).toContain("lv-jor-cifra");
    expect(salida).toContain("lv-jor-dec");
    expect(salida).toContain("+1");
    expect(salida).toContain(",8");
    expect(salida).toContain("en la jornada 9 · 2 de 9 le ganaron");
    expect(salida).not.toContain("(cerrada)");
    expect(salida).toContain("Jornada 10 de 10");
    expect(salida).not.toContain("lv-jornadas-resumen");
  });

  it("la pendiente conserva su fecha y no inventa cifra", () => {
    const salida = htmlCabecera([jornada({ pendiente: true, diaInicio: "2026-12-28", sp: null })]);
    expect(salida).toContain("empieza el 28 de diciembre");
    expect(salida).not.toContain("lv-jor-cifra");
    expect(salida).not.toContain("le ganaron");
  });

  it("tocar una jornada cambia cifra y línea; al plegar quedan ambas", () => {
    const jornadas = [
      jornada({ id: 9, numero: 9, sp: 1.8, ganan: 2 }),
      jornada({ id: 10, numero: 10, enJuego: true, sp: -0.4, ganan: 4 }),
    ];
    function ConEstado() {
      const [elegida, setElegida] = useState<number | null>(null);
      return <TarjetaJornadas jornadas={jornadas} cabecera elegidaId={elegida} onElegir={setElegida}
        subtitulo={<p className="lv-sub">Jornada 10 de 10</p>} />;
    }
    const contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    const raiz = createRoot(contenedor);
    act(() => { raiz.render(<ConEstado />); });
    expect(contenedor.querySelector(".lv-jor-cifra")?.textContent).toContain("0,4");
    expect(contenedor.querySelector(".lv-jor-caption")?.textContent).toBe("S&P 500 en la jornada 10 · 4 de 9 le ganan");
    const boton9 = [...contenedor.querySelectorAll<HTMLButtonElement>(".lv-jornada-col")]
      .find((b) => b.getAttribute("aria-label") === "Jornada 9")!;
    act(() => { boton9.click(); });
    expect(contenedor.querySelector(".lv-jor-cifra")?.textContent).toContain("+1,8");
    expect(contenedor.querySelector(".lv-jor-caption")?.textContent).toBe("S&P 500 en la jornada 9 · 2 de 9 le ganaron");
    const cabecera = contenedor.querySelector<HTMLButtonElement>(".lv-jornadas-cab")!;
    expect(cabecera.getAttribute("aria-expanded")).toBe("true");
    act(() => { cabecera.click(); });
    expect(cabecera.getAttribute("aria-expanded")).toBe("false");
    expect(contenedor.querySelector(".lv-jornadas-cols")).toBeNull();
    expect(contenedor.querySelector(".lv-jor-sub")).toBeNull();
    expect(contenedor.querySelector(".lv-jor-cifra")?.textContent).toContain("+1,8");
    expect(contenedor.querySelector(".lv-jor-caption")?.textContent).toContain("le ganaron");
    expect(contenedor.querySelector(".lv-jor-caption")?.textContent).not.toContain("estrategias");
    act(() => { raiz.unmount(); });
  });
});
