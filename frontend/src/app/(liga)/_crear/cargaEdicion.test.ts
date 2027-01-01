import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCatalogoAmpliado, getFicha, getMercadoAmpliado, getPantallaEditar, miVentana, previsualizarSeleccion, verEstrategia } from "@/lib/liga/api";
import { leerFresco, limpiarPrivado } from "@/lib/liga/cache";
import { cargarEdicion, edicionEnCache, prepararEdicion } from "./cargaEdicion";

vi.mock("@/lib/liga/api", async (original) => ({
  ...(await original<typeof import("@/lib/liga/api")>()),
  getCatalogoAmpliado: vi.fn(), getFicha: vi.fn(), verEstrategia: vi.fn(), getPantallaEditar: vi.fn(),
  getMercadoAmpliado: vi.fn(), miVentana: vi.fn(), previsualizarSeleccion: vi.fn(),
}));

const conEmpresas = (n: number) => ({ receta: { reglas: [], n_empresas: n } }) as never;

describe("carga del editor", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.mocked(getPantallaEditar).mockResolvedValue("No existe");
    vi.mocked(getMercadoAmpliado).mockResolvedValue({} as never);
    vi.mocked(getCatalogoAmpliado).mockResolvedValue({ reglas: [], pesos: { claves: [] }, n_empresas: [5], repartos: ["igual"] } as never);
    vi.mocked(verEstrategia).mockResolvedValue({ nombre: "A", escudo: {}, visibilidad: "privada" } as never);
  });
  afterEach(() => { limpiarPrivado(); vi.useRealTimers(); });

  it("reutiliza lo recién cargado, pero no abre con una receta de hace más de 15 segundos", async () => {
    vi.mocked(getFicha).mockResolvedValue(conEmpresas(5));
    await cargarEdicion("e1");
    expect(edicionEnCache("e1")?.edicion.estado.n_empresas).toBe(5);

    vi.mocked(getFicha).mockResolvedValue(conEmpresas(8));
    vi.advanceTimersByTime(16_000);
    expect(edicionEnCache("e1")).toBeNull();
    const r = await cargarEdicion("e1");
    expect(typeof r !== "string" && r.edicion.estado.n_empresas).toBe(8);
  });

  it("abre con una sola petición: ventana y vista previa viajan con la estrategia", async () => {
    vi.mocked(getPantallaEditar).mockResolvedValue({
      estrategia: { nombre: "A", escudo: {}, visibilidad: "privada" }, receta: { reglas: [], n_empresas: 7 },
      ventana: [{ estrategia_id: "e3" }], preview: { estado: "disponible" },
    } as never);
    prepararEdicion("e3");
    await vi.runAllTimersAsync();
    expect(edicionEnCache("e3")?.edicion.estado.n_empresas).toBe(7);
    expect(leerFresco("ventana")).toEqual([{ estrategia_id: "e3" }]);
    expect(getPantallaEditar).toHaveBeenCalledTimes(1);
    for (const f of [miVentana, previsualizarSeleccion, getFicha, verEstrategia]) expect(f).not.toHaveBeenCalled();
  });

  it("una parte con error se pide por su cuenta y la ventana fresca no se repite", async () => {
    vi.mocked(getPantallaEditar).mockResolvedValue({
      estrategia: { nombre: "A", escudo: {}, visibilidad: "privada" }, receta: null,
      ventana: { error: true }, preview: { error: true },
    } as never);
    vi.mocked(miVentana).mockResolvedValue([]);
    vi.mocked(previsualizarSeleccion).mockResolvedValue({} as never);
    prepararEdicion("e4");
    await vi.runAllTimersAsync();
    expect(miVentana).toHaveBeenCalledTimes(1);
    expect(previsualizarSeleccion).toHaveBeenCalledTimes(1);
    await cargarEdicion("e5");
    expect(vi.mocked(getPantallaEditar).mock.lastCall?.[1]).toBe(true);
  });

  it("un fallo no se queda guardado", async () => {
    vi.mocked(getFicha).mockResolvedValueOnce("sin conexión").mockResolvedValue(conEmpresas(6));
    expect(await cargarEdicion("e2")).toBe("sin conexión");
    expect(typeof await cargarEdicion("e2")).toBe("object");
  });
});
