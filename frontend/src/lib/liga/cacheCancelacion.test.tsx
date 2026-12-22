// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fijar, haFallado, invalidar, limpiarPrivado, obtener, precargar, useCache } from "./cache";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Diferido = {
  senal: AbortSignal;
  resolver: (v: string) => void;
};

let root: Root;
let div: HTMLDivElement;
let vuelos: Diferido[];

beforeEach(() => {
  invalidar("cancelar-clave");
  vuelos = [];
  div = document.createElement("div");
  document.body.appendChild(div);
  root = createRoot(div);
});

afterEach(() => {
  act(() => root.unmount());
  div.remove();
  vi.useRealTimers();
});

/** Lector que nunca resuelve solo: queda en vuelo hasta que la prueba lo resuelve o se aborta. */
function lector(signal: AbortSignal): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    vuelos.push({ senal: signal, resolver: resolve });
    signal.addEventListener("abort", () => reject(new Error("abortada")), { once: true });
  });
}

function LectorClave({ id }: { id: string }) {
  const { datos, cargando, fallo } = useCache<string>("cancelar-clave", lector);
  return (
    <span data-id={id} data-cargando={String(cargando)} data-fallo={String(fallo)}>
      {datos ?? "sin-datos"}
    </span>
  );
}

const pintar = (elementos: React.ReactNode) => act(() => root.render(<>{elementos}</>));
const tick = async () => { await act(async () => {}); };

describe("cancelar al marcharse el último suscriptor", () => {
  it("con dos suscriptores, al irse uno la petición sigue; al irse el otro se aborta tras la gracia", async () => {
    vi.useFakeTimers();
    pintar(<><LectorClave key="uno" id="uno" /><LectorClave key="dos" id="dos" /></>);
    await tick();
    expect(vuelos).toHaveLength(1);

    pintar(<><LectorClave key="uno" id="uno" /></>);
    expect(vuelos[0]!.senal.aborted).toBe(false);

    pintar(<></>);
    expect(vuelos[0]!.senal.aborted).toBe(false);
    act(() => { vi.advanceTimersByTime(1500); });
    expect(vuelos[0]!.senal.aborted).toBe(true);
    expect(haFallado("cancelar-clave")).toBe(false);
  });

  it("al volver tras cancelar pide de nuevo y pinta el dato, sin fallo previo", async () => {
    vi.useFakeTimers();
    pintar(<LectorClave id="uno" />);
    await tick();
    pintar(<></>);
    act(() => { vi.advanceTimersByTime(1500); });
    expect(vuelos[0]!.senal.aborted).toBe(true);

    pintar(<LectorClave id="uno" />);
    await tick();
    expect(vuelos).toHaveLength(2);
    const marca = div.querySelector("[data-id='uno']")!;
    expect(marca.getAttribute("data-fallo")).toBe("false");
    expect(marca.getAttribute("data-cargando")).toBe("true");

    await act(async () => { vuelos[1]!.resolver("dato"); });
    expect(div.querySelector("[data-id='uno']")!.textContent).toBe("dato");
    expect(haFallado("cancelar-clave")).toBe(false);
  });
});

describe("fallo sin nadie esperando", () => {
  it("si la petición falla durante la gracia sin suscriptores, al volver no hay fallo previo", async () => {
    let rechazar: (e: Error) => void = () => {};
    const lectorRechaza = vi.fn((signal: AbortSignal) => new Promise<string>((_resolve, reject) => {
      rechazar = reject;
      signal.addEventListener("abort", () => reject(new Error("abortada")), { once: true });
    }));
    function LectorFalla() {
      const { cargando, fallo } = useCache<string>("cancelar-clave", lectorRechaza);
      return <span data-cargando={String(cargando)} data-fallo={String(fallo)}>x</span>;
    }
    act(() => root.render(<LectorFalla />));
    await tick();
    act(() => root.render(<></>));
    await act(async () => { rechazar(new Error("red")); });
    act(() => root.render(<LectorFalla />));
    const marca = div.querySelector("span")!;
    expect(marca.getAttribute("data-fallo")).toBe("false");
    expect(marca.getAttribute("data-cargando")).toBe("true");
  });
});

describe("vuelo viejo que se asienta tarde", () => {
  it("no cancela el temporizador de descarte de un vuelo más nuevo", async () => {
    vi.useFakeTimers();
    try {
      let resolverViejo: (v: string) => void = () => {};
      const lectorViejo = () => new Promise<string>((resolve) => { resolverViejo = resolve; });
      function LectorViejo() {
        useCache<string>("cancelar-clave", lectorViejo);
        return null;
      }
      pintar(<LectorViejo />);
      await tick();
      pintar(<></>);
      invalidar("cancelar-clave");
      pintar(<LectorClave id="uno" />);
      await tick();
      expect(vuelos).toHaveLength(1);
      pintar(<></>);
      await act(async () => { resolverViejo("viejo"); });
      await tick();
      act(() => { vi.advanceTimersByTime(1500); });
      expect(vuelos[0]!.senal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("invalidar no rechaza a quien espera", () => {
  it("invalidar a media petición no aborta y quien espera con obtener recibe el dato", async () => {
    const promesa = obtener("cancelar-clave", lector);
    await tick();
    expect(vuelos).toHaveLength(1);
    invalidar("cancelar-clave");
    expect(vuelos[0]!.senal.aborted).toBe(false);
    vuelos[0]!.resolver("dato");
    await expect(promesa).resolves.toBe("dato");
  });

  it("fijar a media petición no aborta, quien espera recibe el dato y manda lo fijado", async () => {
    const promesa = obtener("cancelar-clave", lector);
    await tick();
    fijar("cancelar-clave", "fijado");
    expect(vuelos[0]!.senal.aborted).toBe(false);
    vuelos[0]!.resolver("dato");
    await expect(promesa).resolves.toBe("dato");
    expect(await obtener("cancelar-clave", async () => "otro")).toBe("fijado");
  });

  it("limpiarPrivado no guarda en caché el dato anterior, pero no rechaza a quien espera", async () => {
    const promesa = obtener("ficha:cuenta-anterior", lector);
    await tick();
    limpiarPrivado();
    expect(vuelos[0]!.senal.aborted).toBe(false);
    vuelos[0]!.resolver("secreto");
    await expect(promesa).resolves.toBe("secreto");
    const lectorNuevo = vi.fn(async () => "actual");
    expect(await obtener("ficha:cuenta-anterior", lectorNuevo)).toBe("actual");
    expect(lectorNuevo).toHaveBeenCalledTimes(1);
  });
});

describe("precargar compartida", () => {
  it("si un useCache que comparte la precarga se marcha, la petición sigue y el dato queda en caché", async () => {
    precargar("cancelar-clave", lector);
    await tick();
    expect(vuelos).toHaveLength(1);
    pintar(<LectorClave id="uno" />);
    await tick();
    expect(vuelos).toHaveLength(1);
    pintar(<></>);
    expect(vuelos[0]!.senal.aborted).toBe(false);
    await act(async () => { vuelos[0]!.resolver("dato"); });
    const otroLector = vi.fn(async () => "otro");
    expect(await obtener("cancelar-clave", otroLector)).toBe("dato");
    expect(otroLector).not.toHaveBeenCalled();
  });
});
