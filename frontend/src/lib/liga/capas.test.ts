// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  abrirCapaOSustituirHoja,
  abrirHoja,
  buscarCapa,
  cerrarCapa,
  cerrarCapaPrefijo,
  cerrarHojaDiferida,
  empujarCapa,
  leerPila,
  limpiarHojasHuerfanas,
  navegarDesdeAccion,
  prepararNavegacionDesdeHoja,
  reiniciarCapasParaTest,
  subirAlPrincipio,
  suscribirCapas,
  tieneCapa,
} from "./capas";

beforeEach(() => {
  reiniciarCapasParaTest();
  window.history.replaceState({ __NA: true, tree: ["root"] }, "", "/liga");
});

afterEach(() => {
  vi.restoreAllMocks();
  reiniciarCapasParaTest();
});

describe("subir al principio", () => {
  const preparar = () => {
    const subir = vi.fn();
    vi.stubGlobal("scrollTo", subir);
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => { fn(); return 0; });
    return subir;
  };
  afterEach(() => vi.unstubAllGlobals());

  it("con una hoja cerrándose repite tras el retroceso, y solo una vez", () => {
    const subir = preparar();
    abrirHoja("hoja:estilo");
    subirAlPrincipio();
    expect(subir).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
    expect(subir).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
    expect(subir).toHaveBeenCalledTimes(2);
  });

  it("sin hoja abierta no toca los retrocesos posteriores", () => {
    const subir = preparar();
    subirAlPrincipio();
    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
    expect(subir).toHaveBeenCalledTimes(1);
  });
});

describe("pila autodescriptiva de capas", () => {
  it("mantiene las claves propias del router y apila entradas por capa", () => {
    expect(empujarCapa("seg:cartera:c1", "/mias?vista=seguimiento&cartera=c1")).toBe(true);
    expect(empujarCapa("seg:cartera:c1", "/mias?vista=seguimiento&cartera=c1")).toBe(false);
    expect(empujarCapa("seg:pos:AAPL")).toBe(true);

    expect(leerPila()).toEqual(["seg:cartera:c1", "seg:pos:AAPL"]);
    expect(window.history.state.__NA).toBe(true);
    expect(window.history.state.tree).toEqual(["root"]);
    expect(buscarCapa("seg:cartera:")).toBe("seg:cartera:c1");
    expect(buscarCapa("seg:pos:")).toBe("seg:pos:AAPL");
    expect(tieneCapa("seg:pos:AAPL")).toBe(true);
  });

  it("defecto 1 y 2: tras recarga la pila sigue en history.state y la flecha retrocede", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    // Simula entrada que ya existía antes de una recarga.
    window.history.replaceState(
      { __NA: true, __vnPila: ["seg:cartera:c1", "seg:pos:AAPL"] },
      "",
      "/mias?vista=seguimiento&cartera=c1",
    );
    expect(cerrarCapaPrefijo("seg:pos:")).toBe(true);
    expect(back).toHaveBeenCalledTimes(1);

    // Entrada abierta directamente sin capa padre en la pila no llama a back.
    window.history.replaceState({ __NA: true }, "", "/mias?vista=seguimiento&cartera=c1");
    expect(cerrarCapaPrefijo("seg:cartera:")).toBe(false);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("defecto 3: crear una cartera dentro de una hoja sustituye la hoja sin apilarla encima", async () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    abrirHoja("hoja:elegir");
    expect(leerPila()).toEqual(["hoja:elegir"]);

    // Pasar de HojaElegir a HojaCartera sustituye en el mismo sitio y cancela el back diferido.
    cerrarHojaDiferida("hoja:elegir");
    abrirHoja("hoja:cartera");
    await Promise.resolve();
    expect(leerPila()).toEqual(["hoja:cartera"]);
    expect(back).not.toHaveBeenCalled();

    // Crear cartera sustituye la hoja por seg:cartera:c-nueva y cancela el back diferido de la hoja.
    abrirCapaOSustituirHoja("seg:cartera:c-nueva", "/mias?vista=seguimiento&cartera=c-nueva");
    cerrarHojaDiferida("hoja:cartera");
    await Promise.resolve();
    expect(leerPila()).toEqual(["seg:cartera:c-nueva"]);
    expect(window.location.search).toBe("?vista=seguimiento&cartera=c-nueva");
    expect(back).not.toHaveBeenCalled();
  });

  it("cerrarHojaDiferida retrocede si nada la sustituyó", async () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    abrirHoja("hoja:1");
    cerrarHojaDiferida("hoja:1");
    await Promise.resolve();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("descarta hoja huérfana tras recarga o adelante sin dejar entrada muerta", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    Object.defineProperty(window.history, "length", { configurable: true, value: 3 });
    window.history.replaceState(
      { __NA: true, __vnPila: ["seg:cartera:c1", "hoja:muerta"] },
      "",
      "/mias?vista=seguimiento&cartera=c1",
    );
    limpiarHojasHuerfanas();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("defecto 1: adelante a una hoja cerrada no rebota y deja atras usable", async () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    Object.defineProperty(window.history, "length", { configurable: true, value: 3 });
    abrirHoja("hoja:avisos");
    cerrarHojaDiferida("hoja:avisos");
    await Promise.resolve();
    expect(back).toHaveBeenCalledTimes(1);
    back.mockClear();
    go.mockClear();

    // Atras hasta la entrada padre y despues Adelante hasta la entrada de la hoja cerrada.
    window.history.replaceState({ __NA: true }, "", "/liga");
    window.dispatchEvent(new PopStateEvent("popstate", { state: { __NA: true } }));
    await Promise.resolve();
    expect(leerPila()).toEqual([]);

    window.history.replaceState({ __NA: true, __vnPila: ["hoja:avisos"] }, "", "/liga");
    window.dispatchEvent(new PopStateEvent("popstate", { state: { __NA: true, __vnPila: ["hoja:avisos"] } }));
    await Promise.resolve();
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(leerPila()).toEqual(["hoja:avisos"]);

    // Atras sigue funcionando sin disparar otra limpieza.
    window.history.replaceState({ __NA: true }, "", "/otra");
    window.history.replaceState({ __NA: true }, "", "/liga");
    window.dispatchEvent(new PopStateEvent("popstate", { state: { __NA: true } }));
    await Promise.resolve();
    expect(leerPila()).toEqual([]);
    expect(back).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });

  it("prepara navegación con replace desde una hoja sin dejar marca ni llamar a back", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    abrirHoja("hoja:avisos");
    prepararNavegacionDesdeHoja("hoja:avisos");
    cerrarHojaDiferida("hoja:avisos");
    expect(leerPila()).toEqual([]);
    expect(window.history.state.__vnPila).toBeUndefined();
    expect(window.history.state.__NA).toBe(true);
    expect(back).not.toHaveBeenCalled();
  });

  it("al navegar desde el menú de una hoja, su cierre no retrocede y anula la ruta", async () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const router = { push: vi.fn(), replace: vi.fn() };
    abrirHoja("hoja:menu");
    navegarDesdeAccion(router, "/crear/e1");
    cerrarHojaDiferida("hoja:menu");
    await Promise.resolve();
    expect(router.replace).toHaveBeenCalledWith("/crear/e1");
    expect(router.push).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
  });

  it("sin hoja abierta navega con push, para poder volver", () => {
    const router = { push: vi.fn(), replace: vi.fn() };
    navegarDesdeAccion(router, "/crear/e1");
    expect(router.push).toHaveBeenCalledWith("/crear/e1");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("notifica suscriptores en popstate y cerrarCapa multi-nivel usa history.go", () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const oyente = vi.fn();
    const quitar = suscribirCapas(oyente);

    window.history.replaceState({ __vnPila: ["seg:cartera:c1", "seg:pos:AAPL"] }, "", "/mias?vista=seguimiento&cartera=c1");
    expect(cerrarCapa("seg:cartera:c1")).toBe(true);
    expect(go).toHaveBeenCalledWith(-2);

    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
    expect(oyente).toHaveBeenCalledTimes(1);
    quitar();
  });

  it("conserva __vnPila si Next.js sobrescribe history.state sin claves propias tras un popstate", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const quitar = suscribirCapas(() => {});
    window.history.replaceState(
      { __NA: true, __vnPila: ["seg:cartera:c1"] },
      "",
      "/mias?vista=seguimiento&cartera=c1",
    );
    window.dispatchEvent(new PopStateEvent("popstate", { state: { __NA: true, __vnPila: ["seg:cartera:c1"] } }));
    // Simula que Next.js pisa history.state sin preservar __vnPila en su commit.
    window.history.replaceState({ __NA: true }, "", "/mias?vista=seguimiento&cartera=c1");
    expect(leerPila()).toEqual(["seg:cartera:c1"]);
    expect(window.history.state.__vnPila).toEqual(["seg:cartera:c1"]);
    expect(window.history.state.__NA).toBe(true);
    expect(cerrarCapaPrefijo("seg:cartera:")).toBe(true);
    expect(back).toHaveBeenCalledTimes(1);
    quitar();
  });

  it("W2: cerrar capa con hoja encima no dispara un segundo back al desmontar la hoja", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    empujarCapa("seg:lista:l1", "/mias?vista=seguimiento&lista=l1");
    empujarCapa("seg:emp:KO", "/mias?vista=seguimiento&lista=l1&empresa=KO");
    abrirHoja("hoja:opciones");

    expect(cerrarCapaPrefijo("seg:emp:")).toBe(true);
    cerrarHojaDiferida("hoja:opciones");
    await Promise.resolve();

    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith(-2);
    expect(back).not.toHaveBeenCalled();

    window.dispatchEvent(new PopStateEvent("popstate", { state: { __vnPila: ["seg:lista:l1"] } }));
  });

  it("W2: si la hoja ya mando history.back(), cerrarCapa espera su popstate antes de cerrar la capa", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    empujarCapa("seg:lista:l1", "/mias?vista=seguimiento&lista=l1");
    empujarCapa("seg:emp:KO", "/mias?vista=seguimiento&lista=l1&empresa=KO");
    abrirHoja("hoja:opciones");

    cerrarHojaDiferida("hoja:opciones");
    await Promise.resolve();
    expect(back).toHaveBeenCalledTimes(1);

    // popstate de la hoja todavía no ha llegado: no debe lanzar go(-2) encima del back.
    expect(cerrarCapaPrefijo("seg:emp:")).toBe(true);
    expect(go).not.toHaveBeenCalled();
    expect(back).toHaveBeenCalledTimes(1);

    // Al llegar el popstate de la hoja, cierra la capa pendiente con un único back.
    window.history.replaceState({ __vnPila: ["seg:lista:l1", "seg:emp:KO"] }, "", "/mias?vista=seguimiento&lista=l1&empresa=KO");
    window.dispatchEvent(new PopStateEvent("popstate", { state: { __vnPila: ["seg:lista:l1", "seg:emp:KO"] } }));
    expect(back).toHaveBeenCalledTimes(2);
    expect(go).not.toHaveBeenCalled();

    window.dispatchEvent(new PopStateEvent("popstate", { state: { __vnPila: ["seg:lista:l1"] } }));
  });
});
