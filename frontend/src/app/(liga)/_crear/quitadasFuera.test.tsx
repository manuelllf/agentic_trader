// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { Catalogo } from "@/lib/liga/api";
import type { EstadoEstudio } from "./estado";
import { useEstadoEstudio } from "./useEstadoEstudio";

vi.mock("next-intl", async (original) => ({
  ...(await original<typeof import("next-intl")>()), useTranslations: () => (k: string) => k,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/liga/api", async (original) => ({
  ...(await original<typeof import("@/lib/liga/api")>()),
  previsualizarSeleccion: () => new Promise(() => {}),
}));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("empresas quitadas en la cartera de la semana", () => {
  it("entran y salen del estudio sin tocar lo que se está editando", () => {
    const estado = { reglas: [], excluidas: ["AAA"], pesos: {}, n_empresas: 5, reparto: "igual", max_por_sector: 0, idea: "" } as unknown as EstadoEstudio;
    let est!: ReturnType<typeof useEstadoEstudio>;
    const Prueba = ({ fuera }: { fuera: string[] }) => {
      est = useEstadoEstudio({
        catalogo: { max_excluidas: 20, reglas: [] } as unknown as Catalogo, inicial: null,
        edicion: { id: "e1", estado }, quitadasFuera: fuera,
      });
      return null;
    };
    const raiz = createRoot(document.createElement("div"));
    act(() => raiz.render(<Prueba fuera={["AAA"]} />));
    act(() => est.excluirEmpresa("MIA", "Mía"));
    act(() => raiz.render(<Prueba fuera={["AAA", "BBB"]} />));
    expect(est.estado.excluidas).toEqual(["AAA", "MIA", "BBB"]);
    act(() => raiz.render(<Prueba fuera={["BBB"]} />));
    expect(est.estado.excluidas).toEqual(["MIA", "BBB"]);
    act(() => raiz.unmount());
  });
});
