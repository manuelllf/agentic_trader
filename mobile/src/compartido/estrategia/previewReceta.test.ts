import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ClienteLiga } from "@/compartido/api/Api";
import { clavePreviewReceta, cuerpoPreviewReceta, peticionPreviewReceta } from "./previewReceta";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

function receta(params: Record<string, unknown>) {
  return {
    id: "r1",
    reglas: [{ clave: "crece", params }],
    excluidas: [],
    pesos: {},
    n_empresas: 10,
    reparto: "igual",
    max_por_sector: null,
  } as never;
}

describe("clave de la previa de una receta", () => {
  it("es la misma para la misma receta en Mías y en la ficha", () => {
    expect(clavePreviewReceta("e1", receta({ minimo: 5 }))).toEqual(clavePreviewReceta("e1", receta({ minimo: 5 })));
  });

  it("cambia si cambia el contenido, aunque el id de la receta sea el mismo", () => {
    expect(clavePreviewReceta("e1", receta({ minimo: 5 }))).not.toEqual(clavePreviewReceta("e1", receta({ minimo: 9 })));
  });

  it("el cuerpo conserva lo que pide el servidor", () => {
    expect(cuerpoPreviewReceta(receta({ minimo: 5 }))).toMatchObject({
      reglas: [{ clave: "crece", params: { minimo: 5 } }],
      muro: false,
      usar_frescas: false,
      n_empresas: 10,
    });
  });
});

describe("previa al marcharse de Mías", () => {
  it("con dos suscriptores, al irse uno la petición sigue; al irse el otro se aborta", async () => {
    const senales: AbortSignal[] = [];
    const api = {
      POST: vi.fn((_ruta: string, opciones: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
        senales.push(opciones.signal);
        opciones.signal.addEventListener("abort", () => reject(new Error("abortada")), { once: true });
      })),
    } as unknown as ClienteLiga;
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const cuerpo = cuerpoPreviewReceta(receta({ minimo: 5 }));
    const opciones = {
      queryKey: clavePreviewReceta("e1", receta({ minimo: 5 })),
      queryFn: peticionPreviewReceta(api, cuerpo),
      staleTime: 5 * 60_000,
    };
    const uno = new QueryObserver(cliente, opciones);
    const dos = new QueryObserver(cliente, opciones);
    const salirUno = uno.subscribe(() => {});
    const salirDos = dos.subscribe(() => {});
    await Promise.resolve(); await Promise.resolve();
    expect(senales).toHaveLength(1);
    salirUno();
    expect(senales[0]!.aborted).toBe(false);
    salirDos();
    expect(senales[0]!.aborted).toBe(true);
    cliente.clear();
  });
});
