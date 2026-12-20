// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import mensajes from "@vennett/textos/messages/es/auth.json";

const mocks = vi.hoisted(() => ({
  verifyOtp: vi.fn(), getSession: vi.fn(), misEstrategias: vi.fn(), destinoConAvisos: vi.fn(),
}));
const reemplazar = vi.fn();
vi.mock("@/lib/liga/supabase", () => ({
  useSupabase: () => ({
    auth: { verifyOtp: mocks.verifyOtp, getSession: mocks.getSession },
  }),
  supabase: () => ({
    auth: { verifyOtp: mocks.verifyOtp, getSession: mocks.getSession },
  }),
  destinoSeguro: (next: string | null, porDefecto = "/liga") => (next?.startsWith("/") ? next : porDefecto),
}));
vi.mock("@/lib/liga/api", () => ({ misEstrategias: mocks.misEstrategias }));
vi.mock("@/lib/liga/avisos", () => ({
  destinoConAvisos: (origen: string, destino: string) => mocks.destinoConAvisos(origen, destino),
}));
vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslations: () => (key: string) => mensajes[key as keyof typeof mensajes] ?? key,
}));
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
import Callback from "./page";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
async function montar(busqueda: string) {
  vi.stubGlobal("window", {
    location: { search: busqueda, replace: reemplazar },
  });
  mocks.verifyOtp.mockResolvedValue({ error: null });
  mocks.getSession.mockResolvedValue({ data: { session: null } });
  mocks.destinoConAvisos.mockImplementation(async (_origen: string, destino: string) => destino);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Callback)));
  await act(async () => { await new Promise((resolver) => setTimeout(resolver, 0)); });
}
const enlaceMagico = (next?: string) =>
  `?token_hash=abc&type=magiclink${next ? `&next=${encodeURIComponent(next)}` : ""}`;

it("cuenta sin estrategias y destino por defecto entra en Crear", async () => {
  mocks.misEstrategias.mockResolvedValue([]);
  await montar(enlaceMagico("/liga"));
  expect(mocks.misEstrategias).toHaveBeenCalled();
  expect(reemplazar).toHaveBeenCalledWith("/crear");
});
it("cuenta con estrategias mantiene Liga", async () => {
  mocks.misEstrategias.mockResolvedValue([{ id: "e1" }]);
  await montar(enlaceMagico("/liga"));
  expect(reemplazar).toHaveBeenCalledWith("/liga");
});
it("un destino explicito distinto de Liga no consulta estrategias", async () => {
  mocks.misEstrategias.mockResolvedValue([]);
  await montar(enlaceMagico("/mias"));
  expect(mocks.misEstrategias).not.toHaveBeenCalled();
  expect(reemplazar).toHaveBeenCalledWith("/mias");
});
it("si falla la lectura de estrategias mantiene Liga", async () => {
  mocks.misEstrategias.mockRejectedValue(new Error("sin red"));
  await montar(enlaceMagico("/liga"));
  expect(reemplazar).toHaveBeenCalledWith("/liga");
});
it("si la lectura devuelve error mantiene Liga", async () => {
  mocks.misEstrategias.mockResolvedValue("Sin conexión");
  await montar(enlaceMagico("/liga"));
  expect(reemplazar).toHaveBeenCalledWith("/liga");
});
