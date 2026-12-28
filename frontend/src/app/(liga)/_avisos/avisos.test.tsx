// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import leagueEs from "@vennett/textos/messages/es/league.json";
import appEs from "@vennett/textos/messages/es/app.json";
import appLigaEs from "@vennett/textos/messages/es/appLiga.json";
import leagueEn from "@vennett/textos/messages/en/league.json";
import appEn from "@vennett/textos/messages/en/app.json";
import appLigaEn from "@vennett/textos/messages/en/appLiga.json";
import type { Aviso } from "@/lib/liga/api";
import { cuando, textoAviso } from "./textoAviso";
import { HojaAvisos } from "./HojaAvisos";
import { Campana } from "./Campana";
import { fijar, invalidar } from "@/lib/liga/cache";

const messages = { ...leagueEs, ...appEs, ...appLigaEs };

// jsdom no trae showModal ni close.
const dialogo = HTMLElement.prototype as unknown as { showModal?: () => void; close?: () => void };
dialogo.showModal ??= function (this: HTMLElement) { this.setAttribute("open", ""); };
dialogo.close ??= function (this: HTMLElement) { this.removeAttribute("open"); };

const sesion = vi.hoisted(() => ({ estado: "fuera" as string, yo: null as null | { alias: string } }));
vi.mock("../_sesion/SesionContext", () => ({ useSesion: () => sesion }));
const api = vi.hoisted(() => ({
  marcar: vi.fn(async (): Promise<{ sin_leer: number; avisos: never[] } | string> => ({ sin_leer: 0, avisos: [] })),
}));
vi.mock("@/lib/liga/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/liga/api")>();
  return { ...real, marcarAvisosLeidos: api.marcar };
});
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const t = createTranslator({ locale: "es", messages }) as unknown as Parameters<typeof textoAviso>[1];
const mensajesEn = { ...leagueEn, ...appEn, ...appLigaEn };
const tEn = createTranslator({ locale: "en", messages: mensajesEn }) as unknown as Parameters<typeof textoAviso>[1];
const aviso = (tipo: string, datos: Record<string, unknown> = {}): Aviso => ({
  id: 1,
  tipo,
  datos,
  creado: "2026-11-02T14:00:00Z",
  caduca: "2026-12-01T00:00:00Z",
  leido: false,
});

describe("textoAviso", () => {
  it("la cartera lista cuenta lo que entra y sale cuando hay cambios", () => {
    const cierra = "2026-12-21T14:00:00Z";
    const con = textoAviso(aviso("cartera_lista", { cierra, entran: ["XOM"], salen: ["A", "B", "C", "D", "E"] }), t, "es", "Europe/Madrid");
    expect(con?.titulo).toBe("Tu cartera cambia este mes");
    expect(con?.texto).toContain("Entra XOM y sale A, B, C y 2 más.");
    const sin = textoAviso(aviso("cartera_lista", { cierra, entran: [], salen: [] }), t, "es", "Europe/Madrid");
    expect(sin?.titulo).not.toBe("Tu cartera cambia este mes");
  });

  it("cuenta los momentos: primer resultado, primera vez por debajo del S&P y tres meses", () => {
    const datos = { numero: 3, nombre: "Foso", rentabilidad: -2.1, sp: -0.4 };
    const primero = textoAviso(aviso("primer_resultado", datos), t, "es");
    expect(primero?.titulo).toBe("Tu primera jornada ha cerrado");
    expect(primero?.texto).toBe("Foso: −2,1\u00A0% frente al −0,4\u00A0% del S&P 500.");
    expect(primero?.destino.href).toBe("/mias?estrategia=Foso");
    expect(textoAviso(aviso("bajo_sp", datos), t, "es")?.titulo).toBe("Jornada 3 por debajo del S&P");
    expect(textoAviso(aviso("informe_tres_meses", datos), t, "es")?.titulo).toBe("Tres meses con Foso");
    expect(textoAviso(aviso("primer_resultado", { nombre: "Foso" }), t, "es")?.texto).toBe(t("aviso_resumen_sin_datos"));
  });

  it("muestra el total del cierre y conserva los avisos antiguos", () => {
    const a = aviso("resumen_cierre", { numero: 2, total: 52, puesto_general: 5 });
    expect(textoAviso(a, t, "es")?.titulo).toBe("Jornada 2 de 52 cerrada: puesto 5");
    delete a.datos.total;
    expect(textoAviso(a, t, "es")?.titulo).toBe("Jornada 2 cerrada: puesto 5");
  });
  it("traduce la cartera y el cierre en la zona indicada", () => {
    const a = aviso("cartera_lista", { cierra: "2026-11-02T14:00:00Z" });
    const madrid = textoAviso(a, t, "es", "Europe/Madrid");
    expect(madrid?.titulo).toBe("Cartera lista");
    expect(madrid?.texto).toContain("15:00");
    expect(textoAviso(a, t, "es", "America/New_York")?.texto).toContain("09:00");
  });
  it("formatea el resumen y contempla cifras ausentes", () => {
    const a = aviso("resumen_semanal", { numero: 2, rentabilidad: "1.2", sp: "0.9", puesto_general: 5 });
    expect(textoAviso(a, t, "es")?.texto).toContain("+1,2");
    expect(textoAviso(a, t, "es")?.texto).toContain("Puesto 5");
    a.datos.rentabilidad = null;
    expect(textoAviso(a, t, "es")?.texto).toBe("Aún sin cifras de tu estrategia.");
  });
  it("omite tipos desconocidos y cierres ausentes", () => {
    expect(textoAviso(aviso("desconocido"), t, "es")).toBeNull();
    const sinCierre = (tipo: string) => ({ ...aviso(tipo), caduca: "" });
    expect(textoAviso(sinCierre("cartera_lista"), t, "es")).toBeNull();
    expect(textoAviso(sinCierre("cambios_cierran"), t, "es")).toBeNull();
  });
  it("con solo caduca (filas antiguas sin cierra) muestra la cartera lista en es y en", () => {
    const solo = { ...aviso("cartera_lista", { jornada_id: 14 }), caduca: "2026-12-28T14:00:00Z" };
    const es = textoAviso(solo, t, "es", "Europe/Madrid");
    expect(es?.titulo).toBe("Cartera lista");
    expect(es?.texto).toBe("Puedes cambiarla hasta el 28 de diciembre a las 15:00.");
    const en = textoAviso(solo, tEn, "en", "Europe/Madrid");
    expect(en?.titulo).toBe("Portfolio ready");
    expect(en?.texto).toBe("You can change it until December 28 at 15:00.");
  });
  it("con solo caduca y cambios muestra entra y sale en es y en", () => {
    const con = { ...aviso("cartera_lista", { jornada_id: 14, entran: ["XOM"], salen: ["AAPL"] }), caduca: "2026-12-28T14:00:00Z" };
    expect(textoAviso(con, t, "es", "Europe/Madrid")?.titulo).toBe("Tu cartera cambia este mes");
    expect(textoAviso(con, t, "es", "Europe/Madrid")?.texto).toBe("Entra XOM y sale AAPL. Puedes cambiarla hasta el 28 de diciembre a las 15:00.");
    expect(textoAviso(con, tEn, "en", "Europe/Madrid")?.texto).toBe("XOM comes in and AAPL goes out. You can change it until December 28 at 15:00.");
  });
  it("cambios que cierran usa caduca y pasa la hora sin dejar {hora} literal", () => {
    const solo = { ...aviso("cambios_cierran", { jornada_id: 14 }), caduca: "2026-12-28T14:00:00Z" };
    const es = textoAviso(solo, t, "es", "Europe/Madrid");
    expect(es?.titulo).toBe("Quedan 60 minutos");
    expect(es?.texto).toBe("Para cambiar tu cartera antes de las 15:00.");
    const en = textoAviso(solo, tEn, "en", "Europe/Madrid");
    expect(en?.titulo).toBe("60 minutes left");
    expect(en?.texto).toBe("Change your portfolio before 15:00.");
    const conCierra = aviso("cambios_cierran", { jornada_id: 14, cierra: "2026-12-28T14:00:00Z" });
    expect(textoAviso(conCierra, t, "es", "Europe/Madrid")?.texto).not.toContain("{hora}");
  });
  it("primer resultado e informe usan estrategia cuando falta nombre", () => {
    const datos = { numero: 1, estrategia: "Foso de calidad", rentabilidad: "1.50", sp: "0.90" };
    const primero = textoAviso(aviso("primer_resultado", datos), t, "es");
    expect(primero?.texto).toBe("Foso de calidad: +1,5\u00A0% frente al +0,9\u00A0% del S&P 500.");
    expect(textoAviso(aviso("primer_resultado", datos), tEn, "en")?.texto).toBe("Foso de calidad: +1.5\u00A0% vs the S&P 500's +0.9\u00A0%.");
    expect(textoAviso(aviso("informe_tres_meses", datos), t, "es")?.titulo).toBe("Tres meses con Foso de calidad");
    expect(textoAviso(aviso("informe_tres_meses", datos), tEn, "en")?.titulo).toBe("Three months with Foso de calidad");
  });
  it("con estrategia nula no rompe", () => {
    const datos = { numero: 1, estrategia: null, nombre: null, rentabilidad: "1.50", sp: "0.90" };
    expect(() => textoAviso(aviso("primer_resultado", datos), t, "es")).not.toThrow();
    expect(textoAviso(aviso("primer_resultado", datos), t, "es")?.texto).toContain("+1,5");
    expect(textoAviso(aviso("informe_tres_meses", datos), t, "es")?.titulo).toContain("Tres meses con");
  });
});

describe("cuando", () => {
  const ahora = new Date("2026-11-22T14:00:00Z");
  it("muestra la hora del mismo día", () => {
    expect(cuando("2026-11-22T12:00:00Z", ahora, "es", "Europe/Madrid")).toBe("13:00");
  });
  it("muestra el día corto de hace tres días", () => {
    const iso = "2026-11-19T12:00:00Z";
    const esperado = new Intl.DateTimeFormat("es", { weekday: "short", timeZone: "Europe/Madrid" })
      .format(new Date(iso))
      .replace(/\.$/, "");
    expect(cuando(iso, ahora, "es", "Europe/Madrid")).toBe(esperado);
  });
  it("muestra día y mes de hace veinte días", () => {
    const iso = "2026-11-02T12:00:00Z";
    const esperado = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "Europe/Madrid" })
      .format(new Date(iso))
      .replace(/\.$/, "");
    expect(cuando(iso, ahora, "es", "Europe/Madrid")).toBe(esperado);
  });
});

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  sesion.estado = "fuera";
  sesion.yo = null;
  api.marcar.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("muestra cuatro avisos y despliega los seis conservando los nuevos", () => {
  const avisos = Array.from({ length: 6 }, (_, i) => ({ ...aviso("empieza"), id: i + 1, leido: i >= 2 }));
  act(() =>
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <HojaAvisos lista={{ sin_leer: 2, avisos }} fallo={false} onCerrar={vi.fn()} />
      </NextIntlClientProvider>,
    ),
  );
  expect(container.querySelectorAll(".aviso")).toHaveLength(4);
  const mas = container.querySelector<HTMLButtonElement>(".avisos-mas")!;
  expect(mas.textContent).toBe("Ver 2 más");
  expect(mas.getAttribute("aria-expanded")).toBe("false");
  act(() => mas.click());
  expect(container.querySelectorAll(".aviso")).toHaveLength(6);
  expect(Array.from(container.querySelectorAll(".aviso"), (a) => a.classList.contains("nuevo"))).toEqual([
    true,
    true,
    false,
    false,
    false,
    false,
  ]);
});

it("abre el detalle de un aviso y vuelve a la lista sin apilar otra hoja", () => {
  const avisos = [aviso("resumen_semanal", { numero: 2, rentabilidad: "1.2", sp: "0.9", puesto_general: 5 })];
  act(() =>
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <HojaAvisos lista={{ sin_leer: 1, avisos }} fallo={false} onCerrar={vi.fn()} />
      </NextIntlClientProvider>,
    ),
  );
  act(() => container.querySelector<HTMLButtonElement>("button.aviso")!.click());
  expect(container.querySelector(".hoja-liga-nav h2")?.textContent).toBe("Jornada 2, a mitad");
  expect(container.querySelector("dialog")?.getAttribute("aria-labelledby")).toBe(container.querySelector(".hoja-liga-nav h2")?.id);
  expect(container.querySelectorAll("dialog")).toHaveLength(1);
  expect(container.querySelector(".avisos-cta")?.textContent).toBe("Ver mi cartera");
  act(() => container.querySelector<HTMLButtonElement>(".hoja-liga-acc.atras")!.click());
  expect(container.querySelector(".avisos-detalle")).toBeNull();
  expect(container.querySelectorAll(".aviso")).toHaveLength(1);
});

it("cierra con Listo, con Escape y tocando fuera", () => {
  const onCerrar = vi.fn();
  act(() =>
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <HojaAvisos lista={{ sin_leer: 0, avisos: [aviso("empieza")] }} fallo={false} onCerrar={onCerrar} />
      </NextIntlClientProvider>,
    ),
  );
  act(() => container.querySelector<HTMLButtonElement>(".hoja-liga-acc.der")!.click());
  act(() => { container.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true })); });
  act(() => container.querySelector("dialog")!.click());
  expect(onCerrar).toHaveBeenCalledTimes(3);
});

it("sin datos todavía pinta esqueletos y ningún texto de carga", () => {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <HojaAvisos lista={undefined} fallo={false} onCerrar={vi.fn()} />
      </NextIntlClientProvider>,
    ),
  );
  expect(container.querySelectorAll(".aviso-esqueleto")).toHaveLength(3);
  expect(container.querySelectorAll(".aviso")).toHaveLength(0);
  expect(container.textContent).not.toMatch(/cargando/i);
});

it("bloquea el scroll del fondo mientras esta abierta y lo restaura al cerrarse", () => {
  const previo = document.body.style.overflow;
  document.body.style.overflow = "";
  try {
    act(() =>
      root.render(
        <NextIntlClientProvider locale="es" messages={messages}>
          <HojaAvisos lista={{ sin_leer: 0, avisos: [] }} fallo={false} onCerrar={vi.fn()} />
        </NextIntlClientProvider>,
      ),
    );
    expect(document.body.style.overflow).toBe("hidden");
    act(() =>
      root.render(
        <NextIntlClientProvider locale="es" messages={messages}>
          <div />
        </NextIntlClientProvider>,
      ),
    );
    expect(document.body.style.overflow).toBe("");
  } finally {
    document.body.style.overflow = previo;
  }
});

it("sin avisos muestra la frase de la app y el acceso a Cómo te avisamos", () => {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <HojaAvisos lista={{ sin_leer: 0, avisos: [] }} fallo={false} onCerrar={vi.fn()} />
      </NextIntlClientProvider>,
    ),
  );
  expect(container.querySelector(".avisos-vacio-frase")?.textContent).toBe(
    "Aquí llegan las novedades de tus estrategias y de la liga.",
  );
  expect(container.querySelector<HTMLAnchorElement>(".avisos-como")?.getAttribute("href")).toBe("/cuenta/avisos");
});

it("en escritorio el detalle se abre en la misma hoja y vuelve a la lista", () => {
  const original = window.matchMedia;
  window.matchMedia = ((q: string) => ({
    matches: q === "(min-width: 1024px)",
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  try {
    const avisos = [aviso("resumen_semanal", { numero: 2, rentabilidad: "1.2", sp: "0.9", puesto_general: 5 })];
    act(() =>
      root.render(
        <NextIntlClientProvider locale="es" messages={messages}>
          <HojaAvisos lista={{ sin_leer: 1, avisos }} fallo={false} onCerrar={vi.fn()} />
        </NextIntlClientProvider>,
      ),
    );
    act(() => container.querySelector<HTMLButtonElement>("button.aviso")!.click());
    expect(container.querySelector("dialog.hoja-liga")).not.toBeNull();
    expect(container.querySelector(".avisos-detalle")?.textContent).toContain("Puesto 5");
    expect(container.querySelector(".hoja-liga-nav h2")?.textContent).toBe("Jornada 2, a mitad");
    act(() => container.querySelector<HTMLButtonElement>(".hoja-liga-acc.atras")!.click());
    expect(container.querySelector(".avisos-detalle")).toBeNull();
    expect(container.querySelector(".avisos-lista .aviso")).not.toBeNull();
  } finally {
    window.matchMedia = original;
  }
});

it("la campana de cabecera pinta el punto, anuncia los sin leer y abre la hoja", () => {
  sesion.estado = "dentro";
  sesion.yo = { alias: "mia" };
  invalidar("avisos");
  fijar("avisos", { sin_leer: 2, avisos: [aviso("empieza")] });
  try {
    act(() =>
      root.render(
        <NextIntlClientProvider locale="es" messages={messages}>
          <Campana variante="cabecera" />
        </NextIntlClientProvider>,
      ),
    );
    const campana = container.querySelector<HTMLButtonElement>("button.campana")!;
    expect(campana).not.toBeNull();
    expect(campana.getAttribute("aria-label")).toBe("Avisos, 2 nuevos");
    expect(container.querySelector(".campana-punto")).not.toBeNull();
    act(() => campana.click());
    expect(document.querySelector("dialog.hoja-liga")).not.toBeNull();
  } finally {
    invalidar("avisos");
  }
});

it("abrir la campana no marca: quedan sin leer hasta abrir un aviso", () => {
  sesion.estado = "dentro";
  sesion.yo = { alias: "mia" };
  invalidar("avisos");
  fijar("avisos", { sin_leer: 2, avisos: [aviso("empieza")] });
  try {
    act(() =>
      root.render(
        <NextIntlClientProvider locale="es" messages={messages}>
          <Campana variante="cabecera" />
        </NextIntlClientProvider>,
      ),
    );
    act(() => container.querySelector<HTMLButtonElement>("button.campana")!.click());
    expect(document.querySelector("dialog.hoja-liga")).not.toBeNull();
    expect(api.marcar).not.toHaveBeenCalled();
  } finally {
    invalidar("avisos");
  }
});

it("abrir un aviso lo marca una sola vez por hoja", () => {
  const avisos = [aviso("resumen_semanal", { numero: 2, rentabilidad: "1.2", sp: "0.9", puesto_general: 5 })];
  act(() =>
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <HojaAvisos lista={{ sin_leer: 1, avisos }} fallo={false} onCerrar={vi.fn()} />
      </NextIntlClientProvider>,
    ),
  );
  act(() => container.querySelector<HTMLButtonElement>("button.aviso")!.click());
  expect(api.marcar).toHaveBeenCalledTimes(1);
  act(() => container.querySelector<HTMLButtonElement>(".hoja-liga-acc.atras")!.click());
  act(() => container.querySelector<HTMLButtonElement>("button.aviso")!.click());
  expect(api.marcar).toHaveBeenCalledTimes(1);
});

it("el detalle del cierre lleva a la clasificación en su vista de tabla", () => {
  const cierre = [aviso("resumen_cierre", { numero: 2, total: 52, puesto_general: 5, rentabilidad: "1.2", sp: "0.9" })];
  act(() =>
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <HojaAvisos lista={{ sin_leer: 1, avisos: cierre }} fallo={false} onCerrar={vi.fn()} />
      </NextIntlClientProvider>,
    ),
  );
  act(() => container.querySelector<HTMLButtonElement>("button.aviso")!.click());
  expect(container.querySelector<HTMLAnchorElement>(".avisos-cta")?.getAttribute("href")).toBe("/liga?vista=tabla");
});

it("el detalle semanal lleva a la página de su estrategia", () => {
  const semanal = [aviso("resumen_semanal", { numero: 2, nombre: "Beta", rentabilidad: "1.2", sp: "0.9", puesto_general: 5 })];
  act(() =>
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <HojaAvisos lista={{ sin_leer: 1, avisos: semanal }} fallo={false} onCerrar={vi.fn()} />
      </NextIntlClientProvider>,
    ),
  );
  act(() => container.querySelector<HTMLButtonElement>("button.aviso")!.click());
  expect(container.querySelector<HTMLAnchorElement>(".avisos-cta")?.getAttribute("href")).toBe("/mias?estrategia=Beta");
  expect(container.querySelector(".hoja-res")).toBeNull();
});

it("con id de estrategia manda el id, aunque el nombre se repita en otra estrategia", () => {
  const semanal = textoAviso(
    aviso("resumen_semanal", { numero: 2, nombre: "Foso", estrategia_id: "11111111-2222-3333-4444-555555555555", rentabilidad: "1.2", sp: "0.9", puesto_general: 5 }),
    t, "es",
  );
  expect(semanal?.destino.href).toBe("/mias?estrategia=11111111-2222-3333-4444-555555555555");
});

it("sin nombre de estrategia el destino es la página general de Mías", () => {
  const semanal = textoAviso(aviso("resumen_semanal", { numero: 2, rentabilidad: "1.2", sp: "0.9", puesto_general: 5 }), t, "es");
  expect(semanal?.destino.href).toBe("/mias");
});

it("si marcar como leído falla, avisa sin bloquear y reintenta al abrir otro aviso", async () => {
  api.marcar.mockReset();
  api.marcar
    .mockResolvedValueOnce("Error de red")
    .mockResolvedValue({ sin_leer: 0, avisos: [] });
  const avisos = [
    { ...aviso("empieza"), id: 11 },
    { ...aviso("empieza"), id: 12 },
  ];
  act(() =>
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <HojaAvisos lista={{ sin_leer: 2, avisos }} fallo={false} onCerrar={vi.fn()} />
      </NextIntlClientProvider>,
    ),
  );
  await act(async () => {
    container.querySelectorAll<HTMLButtonElement>("button.aviso")[0]!.click();
  });
  await act(async () => {});
  expect(api.marcar).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain("Aún no se ha podido marcar como leído");
  await act(async () => {
    container.querySelector<HTMLButtonElement>(".hoja-liga-acc.atras")!.click();
  });
  await act(async () => {
    container.querySelectorAll<HTMLButtonElement>("button.aviso")[1]!.click();
  });
  await act(async () => {});
  expect(api.marcar).toHaveBeenCalledTimes(2);
  expect(container.textContent).not.toContain("Aún no se ha podido marcar como leído");
});

it("en inglés dice notices y round como la app", () => {
  const cierre = textoAviso(aviso("resumen_cierre", { numero: 2, total: 52, puesto_general: 5, rentabilidad: "1.2", sp: "0.9" }), tEn, "en");
  expect(cierre?.titulo).toBe("Round 2 of 52 closed: position 5");
  const semanal = textoAviso(aviso("resumen_semanal", { numero: 2, rentabilidad: "1.2", sp: "0.9", puesto_general: 5 }), tEn, "en");
  expect(semanal?.titulo).toBe("Round 2, halfway");
});

it("la campana no pinta nada sin sesión", () => {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <Campana variante="cabecera" />
      </NextIntlClientProvider>,
    ),
  );
  expect(container.innerHTML).toBe("");
});
