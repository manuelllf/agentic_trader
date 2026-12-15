// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { createTranslator } from "use-intl/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import calcEs from "@vennett/textos/messages/es/calculadoras.json";
import calcEn from "@vennett/textos/messages/en/calculadoras.json";
import { aporteNecesario, interesCompuesto, objetivoFire } from "@/lib/calculos";
import { CALCULADORAS, calculadoraPorSlug, otrasCalculadoras } from "./catalogo";
import { crearFormateadores } from "./_ui/formato";
import IndiceCalculadoras, { generateMetadata as metaIndice } from "./page";
import PaginaInteresCompuesto, { generateMetadata as metaInteres } from "./interes-compuesto/page";
import { CalculadoraInteres, INICIO_INTERES } from "./interes-compuesto/CalculadoraInteres";
import PaginaAhorroObjetivo, { generateMetadata as metaObjetivo } from "./ahorro-mensual-objetivo/page";
import { CalculadoraObjetivo, INICIO_OBJETIVO } from "./ahorro-mensual-objetivo/CalculadoraObjetivo";
import PaginaFire, { generateMetadata as metaFire } from "./fire/page";
import { CalculadoraFire, INICIO_FIRE } from "./fire/CalculadoraFire";

const idioma = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));
const catalogos = vi.hoisted(() => ({ es: {} as Record<string, string>, en: {} as Record<string, string> }));
Object.assign(catalogos.es, calcEs);
Object.assign(catalogos.en, calcEn);

vi.mock("@/components/Enlace", () => ({
  default: (p: { href: string; className?: string; children: ReactNode }) => (
    <a href={p.href} className={p.className}>
      {p.children}
    </a>
  ),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => createTranslator({ locale: idioma.valor, messages: catalogos[idioma.valor] }),
  getLocale: async () => idioma.valor,
}));

function renderServidor(elemento: ReactNode, locale: "es" | "en" = "es"): string {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={catalogos[locale]}>
      {elemento}
    </NextIntlClientProvider>,
  );
}

function cambiarCampo(input: HTMLInputElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, valor);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("catálogo de calculadoras", () => {
  it("tiene seis calculadoras con slugs únicos y búsqueda por slug", () => {
    expect(CALCULADORAS).toHaveLength(6);
    expect(new Set(CALCULADORAS.map((c) => c.slug)).size).toBe(6);
    expect(calculadoraPorSlug("fire")?.clave).toBe("fire");
    expect(calculadoraPorSlug("no-existe")).toBeUndefined();
    expect(otrasCalculadoras("fire")).toHaveLength(5);
    expect(otrasCalculadoras("fire").map((c) => c.slug)).not.toContain("fire");
  });
});

describe("render de servidor (sin JavaScript)", () => {
  it("el índice lista las seis calculadoras con sus enlaces y JSON-LD", async () => {
    idioma.valor = "es";
    const html = renderServidor(await IndiceCalculadoras(), "es");
    expect(html).toContain(`<h1>${calcEs.calc_indice_titulo}</h1>`);
    for (const c of CALCULADORAS) expect(html).toContain(`href="${c.ruta}"`);
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain('"@type":"ItemList"');
    expect(html).not.toMatch(/calc_[a-z_]+/);
  });

  it("interés compuesto pinta el ejemplo resuelto, la fórmula, la tabla y JSON-LD", async () => {
    idioma.valor = "es";
    const html = renderServidor(await PaginaInteresCompuesto(), "es");
    const fmt = crearFormateadores("es");
    const esperado = interesCompuesto({
      capital: INICIO_INTERES.capital,
      aporte: INICIO_INTERES.aporte,
      tasaAnual: INICIO_INTERES.tasa / 100,
      anios: INICIO_INTERES.anios,
    });
    expect(html).toContain(`<h1>${calcEs.calc_interes_h1}</h1>`);
    expect(html).toContain(fmt.eur.format(esperado.final));
    expect(html).toContain(calcEs.calc_como_titulo);
    expect(html).toContain("<sup>1/12</sup>");
    expect(html).toContain(calcEs.calc_interes_nota);
    expect(html).toContain('href="/calculadoras/fire"');
    expect(html).toContain('"@type":"WebApplication"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).not.toMatch(/calc_[a-z_]+/);
  });

  it("ahorro mensual pinta el ejemplo resuelto en español e inglés", async () => {
    const aporte = Math.ceil(
      aporteNecesario({
        capital: INICIO_OBJETIVO.capital,
        tasaAnual: INICIO_OBJETIVO.tasa / 100,
        anios: INICIO_OBJETIVO.anios,
        objetivo: INICIO_OBJETIVO.objetivo,
      }),
    );

    idioma.valor = "es";
    const htmlEs = renderServidor(await PaginaAhorroObjetivo(), "es");
    expect(htmlEs).toContain(`<h1>${calcEs.calc_objetivo_h1}</h1>`);
    expect(htmlEs).toContain(crearFormateadores("es").eur.format(aporte));
    expect(htmlEs).toContain('"@type":"WebApplication"');
    expect(htmlEs).not.toMatch(/calc_[a-z_]+/);

    idioma.valor = "en";
    const htmlEn = renderServidor(await PaginaAhorroObjetivo(), "en");
    expect(htmlEn).toContain(`<h1>${calcEn.calc_objetivo_h1}</h1>`);
    expect(htmlEn).toContain(crearFormateadores("en").eur.format(aporte));
    expect(htmlEn).not.toMatch(/calc_[a-z_]+/);
  });

  it("FIRE pinta el capital objetivo calculado, el tiempo estimado y JSON-LD", async () => {
    idioma.valor = "es";
    const html = renderServidor(await PaginaFire(), "es");
    const objetivo = objetivoFire({ gastoMensual: INICIO_FIRE.gasto, retirada: INICIO_FIRE.retirada / 100 });
    expect(html).toContain(`<h1>${calcEs.calc_fire_h1}</h1>`);
    expect(html).toContain(crearFormateadores("es").eur.format(objetivo));
    expect(html).toContain(calcEs.calc_fire_nota);
    expect(html).toContain('"@type":"WebApplication"');
    expect(html).not.toMatch(/calc_[a-z_]+/);
  });
});

describe("metadatos", () => {
  const casos = [
    ["indice", metaIndice, null],
    ["interes-compuesto", metaInteres, "interes-compuesto"],
    ["ahorro-mensual-objetivo", metaObjetivo, "ahorro-mensual-objetivo"],
    ["fire", metaFire, "fire"],
  ] as const;

  it.each(casos)("%s cumple longitudes SEO y canonical/imagen en es y en", async (_nombre, fn, slug) => {
    for (const lang of ["es", "en"] as const) {
      idioma.valor = lang;
      const meta = await fn();
      const titulo = String(meta.title ?? "");
      const descripcion = String(meta.description ?? "");
      expect(titulo.length).toBeGreaterThanOrEqual(50);
      expect(titulo.length).toBeLessThanOrEqual(60);
      expect(descripcion.length).toBeGreaterThanOrEqual(140);
      expect(descripcion.length).toBeLessThanOrEqual(160);
      expect(meta.alternates?.canonical).toContain(lang === "en" ? "/en/calculadoras" : "/calculadoras");
      if (slug) {
        const imgs = meta.openGraph?.images;
        const primera = Array.isArray(imgs) ? imgs[0] : imgs;
        const urlImg = typeof primera === "string" ? primera : (primera as { url: string }).url;
        expect(urlImg).toBe(`https://vennett.app/calculadoras/${slug}/imagen${lang === "en" ? "?lang=en" : ""}`);
      }
    }
  });
});

describe("islas de cliente", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function montar(children: ReactNode, locale: "es" | "en" = "es") {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale={locale} messages={catalogos[locale]}>
          {children}
        </NextIntlClientProvider>,
      );
    });
  }

  it("interés compuesto recalcula al cambiar la aportación y avisa si todo es cero", async () => {
    await montar(<CalculadoraInteres />, "es");
    const cifra = () => container.querySelector(".calc-cifra-xl")?.textContent ?? "";
    const inicial = cifra();
    expect(inicial).toBeTruthy();

    const aporteInput = container.querySelector<HTMLInputElement>("#aporte")!;
    await act(async () => cambiarCampo(aporteInput, "2000"));
    expect(cifra()).not.toBe(inicial);

    await act(async () => cambiarCampo(aporteInput, "0"));
    expect(container.querySelector(".calc-aviso")?.textContent).toBe(calcEs.calc_interes_aviso_cero);
  });

  it("interés compuesto permite mover la gráfica con el teclado", async () => {
    await montar(<CalculadoraInteres />, "es");
    const slider = container.querySelector<HTMLDivElement>('[role="slider"]')!;
    expect(slider.getAttribute("aria-valuenow")).toBe("20");
    await act(async () => {
      slider.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    });
    expect(slider.getAttribute("aria-valuenow")).toBe("1");
  });

  it("ahorro mensual recalcula al cambiar el objetivo y muestra 0 si ya se alcanza", async () => {
    await montar(<CalculadoraObjetivo />, "es");
    const cifra = () => container.querySelector(".calc-cifra-xl")?.textContent ?? "";
    const inicial = cifra();

    const objetivoInput = container.querySelector<HTMLInputElement>("#objetivo")!;
    await act(async () => cambiarCampo(objetivoInput, "200000"));
    expect(cifra()).not.toBe(inicial);

    await act(async () => cambiarCampo(objetivoInput, "4000"));
    expect(container.querySelector(".calc-etiqueta")?.textContent).toBe(calcEs.calc_objetivo_etiqueta_ya);
  });

  it("FIRE recalcula el capital objetivo al cambiar el gasto mensual", async () => {
    await montar(<CalculadoraFire anioBase={2026} mesBase={11} />, "es");
    const fmt = crearFormateadores("es");
    expect(container.querySelector(".calc-cifra-xl")?.textContent).toBe(fmt.eur.format(600000));

    const gastoInput = container.querySelector<HTMLInputElement>("#gasto")!;
    await act(async () => cambiarCampo(gastoInput, "3000"));
    expect(container.querySelector(".calc-cifra-xl")?.textContent).toBe(fmt.eur.format(900000));
  });
});
