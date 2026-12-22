import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ClienteLiga } from "@/compartido/api/Api";
import { peticionFicha } from "./ficha";

type Diferido = { senal: AbortSignal; resolver: (v: unknown) => void };

const tick = async () => { await Promise.resolve(); await Promise.resolve(); };

function apiDiferida() {
  const llamadas: Diferido[] = [];
  const api = {
    GET: vi.fn((_ruta: string, opciones: { signal: AbortSignal }) => new Promise((resolve, reject) => {
      llamadas.push({ senal: opciones.signal, resolver: resolve });
      opciones.signal.addEventListener("abort", () => reject(new Error("abortada")), { once: true });
    })),
  } as unknown as ClienteLiga;
  return { api, llamadas, GET: api.GET as unknown as ReturnType<typeof vi.fn> };
}

describe("ficha de Mías al marcharse de la pantalla", () => {
  it("con dos suscriptores, al irse uno la petición sigue; al irse el otro se aborta y al volver pide de nuevo", async () => {
    const { api, llamadas, GET } = apiDiferida();
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const opciones = {
      queryKey: ["liga", "ficha", "e1"] as const,
      queryFn: peticionFicha(api, "e1"),
      staleTime: 60_000,
    };
    const uno = new QueryObserver(cliente, opciones);
    const dos = new QueryObserver(cliente, opciones);
    const salirUno = uno.subscribe(() => {});
    const salirDos = dos.subscribe(() => {});
    await tick();
    expect(GET).toHaveBeenCalledTimes(1);
    expect(llamadas[0]!.senal.aborted).toBe(false);

    salirUno();
    expect(llamadas[0]!.senal.aborted).toBe(false);

    salirDos();
    expect(llamadas[0]!.senal.aborted).toBe(true);

    const otraVez = new QueryObserver(cliente, opciones);
    const salirOtra = otraVez.subscribe(() => {});
    await tick();
    expect(GET).toHaveBeenCalledTimes(2);
    await tick();
    llamadas[1]!.resolver({ data: { id: "e1" }, response: { status: 200, ok: true } });
    await tick(); await tick();
    expect(cliente.getQueryData(["liga", "ficha", "e1"])).toEqual({ id: "e1" });
    salirOtra();
    cliente.clear();
  });
});
