// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { llamar } from "./api";
import * as avisos from "./avisos";
import { invalidar } from "./cache";

vi.mock("./api", () => ({ llamar: vi.fn() }));
const base: Parameters<typeof avisos.pantallaAvisosAlta>[0] = {
  origen: "confirmar", destino: "/liga", soportado: true, iphoneFuera: false,
  permiso: "default", preguntado: false, pospuesto: false, suscrito: false,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("estado compartido de avisos", () => {
  beforeEach(() => invalidar("avisos-estado"));

  it("tras cambiar el resumen, la siguiente lectura no devuelve el valor viejo", async () => {
    const estado = (resumen: boolean) => ({ dispositivos: [], maximo: 3, resumen_correo: resumen });
    const llamarMock = vi.mocked(llamar);
    llamarMock.mockResolvedValueOnce(estado(true));
    llamarMock.mockResolvedValueOnce({ resumen_correo: false });
    llamarMock.mockResolvedValueOnce(estado(false));

    expect(await avisos.estadoAvisos()).toEqual(estado(true));
    expect(await avisos.cambiarResumenCorreo(false)).toEqual({ resumen_correo: false });
    expect(await avisos.estadoAvisos()).toEqual(estado(false));
    expect(llamarMock).toHaveBeenCalledTimes(3);
  });
});

describe("pantallaAvisosAlta", () => {
  it.each<[string, Partial<typeof base>, "avisos" | "ios" | "correo" | null]>([
    ["alta compatible", {}, "avisos"],
    ["confirmación en inglés hacia la liga", { destino: "/en/liga" }, "avisos"],
    ["confirmación hacia crear no interrumpe", { destino: "/crear" }, null],
    ["confirmación en inglés hacia otra pantalla", { destino: "/en/crear" }, null],
    ["confirmación hacia otra pantalla", { destino: "/completar" }, null],
    ["confirmación excluida antes de iOS", { destino: "/cuenta", soportado: false, iphoneFuera: true }, null],
    ["resto admite otro destino", { origen: "resto", destino: "/cuenta" }, "avisos"],
    ["ya preguntado", { preguntado: true }, null],
    ["ya suscrito", { suscrito: true }, null],
    ["preguntado antes de iOS", { preguntado: true, soportado: false, iphoneFuera: true }, null],
    ["suscrito antes de iOS", { suscrito: true, soportado: false, iphoneFuera: true }, null],
    ["sin soporte, solo correo", { soportado: false }, "correo"],
    ["iOS sin instalar", { soportado: false, iphoneFuera: true, permiso: "no-disponible" }, "ios"],
    ["iOS antes del permiso denegado", { soportado: false, iphoneFuera: true, permiso: "denied" }, "ios"],
    ["permiso denegado, solo correo", { permiso: "denied" }, "correo"],
    ["ya dijo ahora no, no vuelve en el alta", { origen: "resto", pospuesto: true }, null],
    ["ya dijo ahora no, no vuelve al confirmar", { origen: "confirmar", destino: "/en/liga", pospuesto: true }, null],
    ["tras la primera estrategia vuelve quien dijo ahora no", { origen: "estrategia", destino: "/mias", pospuesto: true }, "avisos"],
    ["tras la primera estrategia se ofrece a quien nunca la vio", { origen: "estrategia", destino: "/mias" }, "avisos"],
    ["tras la primera estrategia, sin soporte, solo correo", { origen: "estrategia", destino: "/mias", soportado: false }, "correo"],
    ["tras la primera estrategia, permiso denegado, solo correo", { origen: "estrategia", destino: "/mias", permiso: "denied" }, "correo"],
    ["tras la primera estrategia no vuelve si ya preguntó", { origen: "estrategia", destino: "/mias", pospuesto: true, preguntado: true }, null],
    ["tras la primera estrategia no vuelve si ya preguntó sin posponer", { origen: "estrategia", destino: "/mias", preguntado: true }, null],
    ["tras la primera estrategia no vuelve si ya tiene Web Push", { origen: "estrategia", destino: "/mias", suscrito: true }, null],
    ["permiso concedido", { permiso: "granted" }, "avisos"],
    ["permiso no disponible", { permiso: "no-disponible" }, "avisos"],
    ["iOS con soporte", { iphoneFuera: true }, "avisos"],
  ])("%s", (_, cambios, resultado) => {
    expect(avisos.pantallaAvisosAlta({ ...base, ...cambios })).toBe(resultado);
  });
});

describe("avisos pospuestos", () => {
  it("recuerda el «ahora no» en este dispositivo", () => {
    expect(avisos.avisosPospuestos()).toBe(false);
    avisos.posponerAvisos();
    expect(avisos.avisosPospuestos()).toBe(true);
  });
});

describe("destinoConAvisos", () => {
  afterEach(() => { delete (navigator as { serviceWorker?: unknown }).serviceWorker; });

  it("devuelve el destino cuando ya se preguntó", async () => {
    vi.stubGlobal("Notification", { permission: "default" });
    avisos.marcarAvisosPreguntados();
    expect(await avisos.destinoConAvisos("resto", "/liga")).toBe("/liga");
  });

  it("con el permiso denegado ofrece igualmente el correo", async () => {
    vi.stubGlobal("Notification", { permission: "denied" });
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription: async () => null } }) },
    });
    expect(await avisos.destinoConAvisos("resto", "/liga")).toBe("/avisos-alta?next=%2Fliga");
  });

  it("no se queda esperando si el navegador nunca termina de preparar los avisos", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Notification", { permission: "default" });
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true, value: { ready: new Promise(() => {}) },
    });
    let url = "";
    void avisos.destinoConAvisos("resto", "/liga").then((r) => { url = r; });
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();
    expect(url).toBe("/avisos-alta?next=%2Fliga");
  });

  it("activar termina con error si el navegador nunca termina de prepararlos", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Notification", { requestPermission: async () => "granted" });
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true, value: { ready: new Promise(() => {}) },
    });
    let fin: unknown = "esperando";
    void avisos.activarAvisos().then((r) => { fin = r; });
    await vi.advanceTimersByTimeAsync(10_000);
    vi.useRealTimers();
    expect(fin).toBe("error");
  });

  it("marca de dónde viene cuando la pantalla se ofrece tras la primera estrategia", async () => {
    vi.stubGlobal("Notification", { permission: "default" });
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription: async () => null } }) },
    });
    avisos.posponerAvisos();
    expect(await avisos.destinoConAvisos("estrategia", "/mias")).toBe(
      "/avisos-alta?next=" + encodeURIComponent("/mias") + "&desde=estrategia",
    );
  });

  it("tras la primera estrategia ofrece la pantalla aunque nunca se pospuso y conserva el destino", async () => {
    vi.stubGlobal("Notification", { permission: "default" });
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription: async () => null } }) },
    });
    expect(await avisos.destinoConAvisos("estrategia", "/mias")).toBe(
      "/avisos-alta?next=" + encodeURIComponent("/mias") + "&desde=estrategia",
    );
    expect(await avisos.destinoConAvisos("estrategia", "/en/mias")).toBe(
      "/avisos-alta?next=" + encodeURIComponent("/en/mias") + "&desde=estrategia",
    );
  });

  it("al confirmar en inglés conserva el destino en inglés", async () => {
    vi.stubGlobal("Notification", { permission: "default" });
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription: async () => null } }) },
    });
    expect(await avisos.destinoConAvisos("confirmar", "/en/liga")).toBe(
      "/avisos-alta?next=" + encodeURIComponent("/en/liga"),
    );
  });

  it("manda a la pantalla de avisos cuando la hay", async () => {
    vi.stubGlobal("Notification", { permission: "default" });
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription: async () => null } }) },
    });
    const destino = "/liga?cartera=uno&vista=dos";
    expect(await avisos.destinoConAvisos("resto", destino)).toBe(
      "/avisos-alta?next=" + encodeURIComponent(destino),
    );
  });
});

it("recuerda la respuesta en este dispositivo", () => {
  expect(avisos.yaPreguntado()).toBe(false);
  avisos.marcarAvisosPreguntados();
  expect(localStorage.getItem("vennett.avisos.preguntado")).toBe("1");
  expect(avisos.yaPreguntado()).toBe(true);
});

it("tolera fallos de lectura y escritura", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("sin almacenamiento"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("sin almacenamiento"); });
  expect(avisos.yaPreguntado()).toBe(false);
  expect(() => avisos.marcarAvisosPreguntados()).not.toThrow();
});

it("tolera que no se pueda acceder a localStorage", () => {
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new Error("sin acceso"); });
  expect(avisos.yaPreguntado()).toBe(false);
  expect(() => avisos.marcarAvisosPreguntados()).not.toThrow();
});

describe("correoInicial", () => {
  const ahora = Date.parse("2026-12-16T12:00:00Z");
  it.each<[string, boolean | undefined, string | undefined, boolean]>([
    ["cuenta de hoy, correo apagado de fábrica", false, "2026-12-16T09:00:00Z", true],
    ["cuenta de hace dos días", false, "2026-12-14T12:30:00Z", true],
    ["cuenta antigua con el correo apagado: se respeta", false, "2026-11-01T09:00:00Z", false],
    ["cuenta antigua con el correo encendido", true, "2026-11-01T09:00:00Z", true],
    ["sin fecha de alta", false, undefined, false],
    ["sin dato de correo en cuenta nueva", undefined, "2026-12-16T09:00:00Z", true],
  ])("%s", (_, activo, creada, esperado) => {
    expect(avisos.correoInicial(activo, creada, ahora)).toBe(esperado);
  });
});
