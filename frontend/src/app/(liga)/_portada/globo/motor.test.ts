// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodificarMapa, etiquetaElegida, Globo, objetivoGiro, visibilidadElegida, type Elegida } from "./motor";

describe("decodificarMapa", () => {
  it("lee cuatro bits por dígito, el más alto primero", () => {
    expect(Array.from(decodificarMapa("a5", 8))).toEqual([1, 0, 1, 0, 0, 1, 0, 1]);
  });
  it("rellena con ceros si el texto es corto", () => {
    expect(Array.from(decodificarMapa("f", 8))).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
  });
  it("respeta n aunque sobren dígitos", () => {
    expect(decodificarMapa("ff", 5).length).toBe(5);
  });
});

function puntos(dirs: [number, number, number][]) {
  return {
    px: new Float32Array(dirs.map((d) => d[0])),
    py: new Float32Array(dirs.map((d) => d[1])),
    pz: new Float32Array(dirs.map((d) => d[2])),
    rangos: dirs.map((_, i) => i),
  };
}

describe("objetivoGiro", () => {
  it("deja de cara un grupo alrededor de +x", () => {
    const p = puntos([[1, 0, 0.05], [1, 0, -0.05], [1, 0.05, 0], [1, -0.05, 0], [1, 0, 0]]);
    const o = objetivoGiro(p.px, p.py, p.pz, p.rangos, 0);
    expect(o.y).toBeCloseTo(-Math.PI / 2, 1);
    expect(o.x).toBeCloseTo(-0.12, 1);
  });
  it("gira por el camino corto", () => {
    const p = puntos([[0, 0, 1]]);
    expect(objetivoGiro(p.px, p.py, p.pz, p.rangos, 2 * Math.PI - 0.1).y).toBeCloseTo(2 * Math.PI, 5);
  });
  it("limita la inclinación a 1,2", () => {
    const p = puntos([[0, 1, 0.001]]);
    expect(objetivoGiro(p.px, p.py, p.pz, p.rangos, 0).x).toBe(1.2);
    const q = puntos([[0, -1, 0.001]]);
    expect(objetivoGiro(q.px, q.py, q.pz, q.rangos, 0).x).toBe(-1.2);
  });
});

describe("visibilidadElegida", () => {
  it.each([3, 5, 7, 10])("hace visibles todas las %i empresas al terminar la animación", (n) => {
    for (let i = 0; i < n; i++) {
      expect(visibilidadElegida(1, n, i)).toBe(1);
    }
  });

  it("reparte la aparición progresiva para 10 empresas", () => {
    expect(visibilidadElegida(0, 10, 0)).toBe(0);
    expect(visibilidadElegida(0.5, 10, 4)).toBe(1);
    expect(visibilidadElegida(0.5, 10, 5)).toBe(0);
    expect(visibilidadElegida(0.55, 10, 5)).toBeCloseTo(0.5, 5);
    expect(visibilidadElegida(0.95, 10, 9)).toBeCloseTo(0.5, 5);
  });

  it("acota el resultado entre 0 y 1", () => {
    expect(visibilidadElegida(-0.5, 5, 0)).toBe(0);
    expect(visibilidadElegida(2, 5, 0)).toBe(1);
  });
});

describe("etiquetaElegida", () => {
  const muestra: Elegida = { ticker: "AAPL", rango: 0 };

  it("muestra posición y ticker cuando la empresa está en foco", () => {
    expect(etiquetaElegida(muestra, 0, true)).toBe("1 AAPL");
    expect(etiquetaElegida({ ticker: "NVDA", rango: 9 }, 9, true)).toBe("10 NVDA");
  });

  it("muestra solo la posición cuando no está en foco", () => {
    expect(etiquetaElegida(muestra, 0, false)).toBe("1");
    expect(etiquetaElegida({ ticker: "NVDA", rango: 9 }, 9, false)).toBe("10");
  });
});

function contextoFalso(textos: string[]) {
  const grad = { addColorStop: vi.fn() };
  return {
    createRadialGradient: vi.fn(() => grad),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn((txt: string) => ({ width: txt.length * 7 })),
    strokeText: vi.fn(),
    fillText: vi.fn((txt: string) => { textos.push(txt); }),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    shadowColor: "",
    shadowBlur: 0,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
  } as unknown as CanvasRenderingContext2D;
}

describe("Globo", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("enciende y se destruye sin fallar en jsdom", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    const lienzo = document.createElement("canvas");
    const caja = document.createElement("div");
    document.body.append(caja); caja.append(lienzo);
    const n = 50;
    const alContar = vi.fn();
    const g = new Globo(lienzo, caja, { total: n, anillos: [{ rango: 10, etiqueta: "x" }], alContar, alTocar: vi.fn() });
    const bits = decodificarMapa("ffffffffffffffffffff", n);
    expect(() => g.encender(bits, [{ ticker: "AAA", rango: 1 }, { ticker: "BBB", rango: 2 }], 40)).not.toThrow();
    g.senalar(-1, 3);
    expect(() => g.destruir()).not.toThrow();
  });

  it("pinta hasta 10 elegidas y solo pone ticker a la que está en foco", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("Path2D", class { moveTo() {} arc() {} });
    const colas: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { colas.push(cb); return colas.length; });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const textos: string[] = [];
    const ctx = contextoFalso(textos);
    const lienzo = document.createElement("canvas");
    vi.spyOn(lienzo, "getContext").mockReturnValue(ctx);
    const caja = document.createElement("div");
    document.body.append(caja); caja.append(lienzo);

    const n = 40;
    const elegidas: Elegida[] = Array.from({ length: 10 }, (_, i) => ({ ticker: `T${i + 1}`, rango: i }));
    const g = new Globo(lienzo, caja, { total: n, anillos: [], alContar: vi.fn(), alTocar: vi.fn() });
    g.encender(decodificarMapa("ffffffffff", n), elegidas, n);

    const pintarFrame = () => {
      textos.length = 0;
      const cb = colas.pop();
      cb?.(performance.now());
    };
    pintarFrame();

    expect(textos.length).toBeGreaterThan(0);
    expect(textos.filter((t) => t.includes(" "))).toEqual(["1 T1"]);
    expect(textos.every((t) => t === "1 T1" || /^\d+$/.test(t))).toBe(true);

    // Al cambiar el foco a una empresa visible más allá de la 5.ª, pasa a mostrar su ticker.
    const otra = textos.find((t) => /^\d+$/.test(t) && Number(t) > 5) ?? textos.find((t) => /^\d+$/.test(t));
    expect(otra).toBeDefined();
    const indice = Number(otra) - 1;
    g.senalar(indice, -1);
    pintarFrame();
    expect(textos).toContain(`${indice + 1} T${indice + 1}`);
    expect(textos).not.toContain("1 T1");
    g.destruir();
  });

  // En el móvil el dedo sobre la bola hacía scroll o recargaba la página en vez de girarla.
  it("un dedo sobre la bola no deja que el navegador mueva la página; fuera de ella, sí", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    const lienzo = document.createElement("canvas");
    const caja = document.createElement("div");
    document.body.append(caja); caja.append(lienzo);
    const g = new Globo(lienzo, caja, { total: 10, anillos: [], alContar: vi.fn(), alTocar: vi.fn() });
    // En jsdom el lienzo mide 220 px en (0, 0): centro en 110 y radio de 88.
    const toque = (x: number, y: number, dedos = 1) => {
      const ev = new Event("touchstart", { cancelable: true });
      Object.defineProperty(ev, "touches", { value: Array.from({ length: dedos }, () => ({ clientX: x, clientY: y })) });
      lienzo.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    expect(toque(110, 110)).toBe(true);
    expect(toque(150, 60)).toBe(true);
    expect(toque(4, 4)).toBe(false);
    expect(toque(110, 110, 2)).toBe(false);
    g.destruir();
    expect(toque(110, 110)).toBe(false);
  });
});
