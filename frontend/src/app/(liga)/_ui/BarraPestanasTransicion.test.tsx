// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { indiceDePestana, navegarConTransicion, terminarTransicion } from "./BarraPestanas";
import { cambiarDePestana } from "./navegacionLiga";

vi.mock("../_avisos/Campana", () => ({ Campana: () => null }));
vi.mock("@/lib/liga/cache", () => ({ precargar: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/liga",
  useRouter: () => ({ prefetch: vi.fn(), push: vi.fn() }),
}));
vi.mock("../_sesion/SesionContext", () => ({
  useSesion: () => ({ estado: "fuera", yo: null, cerrarSesion: vi.fn() }),
}));

describe("indiceDePestana", () => {
  it.each([
    ["liga", 0], ["privadas", 1], ["crear", 2], ["mias", 3], ["cuenta", 4],
  ])("la pastilla de %s va en la posición %i", (clave, posicion) => {
    expect(indiceDePestana(clave)).toBe(posicion);
  });

  it("sin pestaña activa no hay pastilla", () => {
    expect(indiceDePestana(null)).toBeNull();
  });
});

describe("cambiarDePestana", () => {
  const raiz = document.documentElement;
  it.each([[0, 3, "adelante"], [4, 1, "atras"], [null, 2, "adelante"]])(
    "de %s a %s va hacia %s y la marca se quita al acabar", async (desde, hasta, sentido) => {
      let acabar = () => {};
      const finished = new Promise<void>((listo) => { acabar = listo; });
      cambiarDePestana(desde, hasta, () => ({ finished }));
      expect(raiz.dataset.cambio).toBe(sentido);
      expect(raiz.style.getPropertyValue("--cambio-desde")).toBe(desde === null ? "" : String(desde));
      acabar();
      await finished;
      await Promise.resolve();
      expect(raiz.dataset.cambio).toBeUndefined();
      expect(raiz.style.getPropertyValue("--cambio-desde")).toBe("");
    });

  it("un segundo cambio no pierde su marca cuando acaba el primero", async () => {
    let acabar = () => {};
    const finished = new Promise<void>((listo) => { acabar = listo; });
    cambiarDePestana(0, 3, () => ({ finished }));
    cambiarDePestana(3, 1, () => ({ finished: new Promise(() => {}) }));
    acabar();
    await finished;
    await Promise.resolve();
    expect(raiz.dataset.cambio).toBe("atras");
  });

  it("sin transición de vista no deja marca", () => {
    cambiarDePestana(0, 1, () => undefined);
    expect(raiz.dataset.cambio).toBeUndefined();
  });
});

describe("navegarConTransicion", () => {
  it("sin transición de vista en el navegador, cambia de ruta sin animar", () => {
    const push = vi.fn();
    navegarConTransicion("/privadas", { push }, {} as Document);
    expect(push).toHaveBeenCalledWith("/privadas");
  });

  it("con transición de vista, la ruta cambia dentro de ella y la termina la barra nueva", async () => {
    const push = vi.fn();
    let cambio: Promise<void> | undefined;
    const doc = {
      startViewTransition: vi.fn((callback: () => Promise<void>) => {
        cambio = callback();
        return {};
      }),
    } as unknown as Document;

    navegarConTransicion("/crear", { push }, doc);

    expect(doc.startViewTransition).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/crear");
    terminarTransicion();
    await expect(cambio).resolves.toBeUndefined();
  });

  it("apaga el pendiente antes de abrir la transición, no después de la foto", async () => {
    const orden: string[] = [];
    const push = vi.fn(() => { orden.push("push"); });
    let cambio: Promise<void> | undefined;
    const doc = {
      startViewTransition: vi.fn((callback: () => Promise<void>) => {
        orden.push("transicion");
        cambio = callback();
        return {};
      }),
    } as unknown as Document;
    navegarConTransicion("/privadas", { push }, doc, () => { orden.push("limpiar"); });
    expect(orden).toEqual(["limpiar", "transicion", "push"]);
    terminarTransicion();
    await expect(cambio).resolves.toBeUndefined();
  });

  it("terminar sin transición pendiente no hace nada", () => {
    expect(() => terminarTransicion()).not.toThrow();
  });
});
