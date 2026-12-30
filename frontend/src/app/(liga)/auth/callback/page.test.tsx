// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import mensajes from "@vennett/textos/messages/es/auth.json";
import { codificarProcedencia } from "@/lib/liga/procedencia";

const mocks = vi.hoisted(() => ({
  verifyOtp: vi.fn(), exchangeCodeForSession: vi.fn(), getSession: vi.fn(),
  misEstrategias: vi.fn(), destinoConAvisos: vi.fn(),
}));
const reemplazar = vi.fn();
vi.mock("@/lib/liga/supabase", () => ({
  useSupabase: () => ({
    auth: {
      verifyOtp: mocks.verifyOtp,
      exchangeCodeForSession: mocks.exchangeCodeForSession,
      getSession: mocks.getSession,
    },
  }),
  supabase: () => ({
    auth: {
      verifyOtp: mocks.verifyOtp,
      exchangeCodeForSession: mocks.exchangeCodeForSession,
      getSession: mocks.getSession,
    },
  }),
  destinoSeguro: (next: string | null, porDefecto = "/liga") => (next?.startsWith("/") ? next : porDefecto),
  codificarDestino: (next: string | null) => next,
}));
vi.mock("@/lib/liga/api", () => ({ misEstrategias: mocks.misEstrategias, getYo: async () => null }));
vi.mock("../../_ui/Bienvenida", () => ({ Bienvenida: () => null, esperarBienvenida: async () => {} }));
vi.mock("@/lib/liga/avisos", () => ({
  destinoConAvisos: (origen: string, destino: string) => mocks.destinoConAvisos(origen, destino),
}));
vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslations: () => (key: string) => mensajes[key as keyof typeof mensajes] ?? key,
  useLocale: () => "es",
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
  mocks.exchangeCodeForSession.mockResolvedValue({ data: { session: { access_token: "tok" } }, error: null });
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
it("vuelta PKCE de Google conserva next explicito", async () => {
  mocks.misEstrategias.mockResolvedValue([]);
  await montar("?code=abc&next=%2Fmias");
  expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("abc");
  expect(mocks.misEstrategias).not.toHaveBeenCalled();
  expect(reemplazar).toHaveBeenCalledWith("/mias");
});
it("vuelta PKCE de Google sin estrategias y con next por defecto entra en Crear", async () => {
  mocks.misEstrategias.mockResolvedValue([]);
  await montar("?code=abc&next=%2Fliga");
  expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("abc");
  expect(reemplazar).toHaveBeenCalledWith("/crear");
});
it("recuperacion conserva next sin consultar estrategias ni avisos", async () => {
  await montar("?token_hash=abc&type=recovery&next=%2Fcambiar-clave");
  expect(mocks.misEstrategias).not.toHaveBeenCalled();
  expect(mocks.destinoConAvisos).not.toHaveBeenCalled();
  expect(reemplazar).toHaveBeenCalledWith("/cambiar-clave");
});
it("si falla el canje pero ya hay sesion entra igualmente en next", async () => {
  mocks.exchangeCodeForSession.mockResolvedValue({ data: { session: null }, error: new Error("caducado") });
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: "tok" } } });
  await montar("?code=abc&next=%2Fmias");
  expect(reemplazar).toHaveBeenCalledWith("/mias");
});
it("vuelta de Google con de envia POST /liga/yo/procedencia sin bloquear la entrada", async () => {
  const fetchMock = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetchMock);
  const de = codificarProcedencia({ plataforma: "web", idioma: "es", ruta: "/blog/guia", utm_source: "linkedin" });
  await montar(`?code=abc&next=%2Fmias&de=${de}`);
  expect(reemplazar).toHaveBeenCalledWith("/mias");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toMatch(/\/liga\/yo\/procedencia$/);
  expect(init.method).toBe("POST");
  expect(init.keepalive).toBe(true);
  expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  expect(JSON.parse(String(init.body))).toEqual({
    plataforma: "web",
    idioma: "es",
    ruta: "/blog/guia",
    utm_source: "linkedin",
  });
});
it("con de invalido o ausente no envia procedencia y entra igual", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  await montar("?code=abc&next=%2Fmias&de=basura!!!");
  expect(reemplazar).toHaveBeenCalledWith("/mias");
  expect(fetchMock).not.toHaveBeenCalled();
});
