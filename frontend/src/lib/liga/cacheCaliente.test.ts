// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLAVE_CALIENTE, borrarCalientePrivado, fijar, fijarSesionCaliente, guardarCalienteAhora,
  invalidar, limpiarPrivado, obtener, restaurarCalientePrivado, restaurarCalientePublico,
} from "./cache";

type SobreDisco = {
  v?: number;
  tumba?: { en: number; dueno: string | null } | null;
  entradas?: Record<string, { en: number; dueno: string | null; datos: unknown }>;
};

const leerSobre = () => JSON.parse(localStorage.getItem(CLAVE_CALIENTE) ?? "{}") as SobreDisco;

function limpiarTodo() {
  fijarSesionCaliente(null, false);
  borrarCalientePrivado();
  fijarSesionCaliente(null, false);
  localStorage.removeItem(CLAVE_CALIENTE);
  invalidar("portada", "mis-estrategias", "yo", "clasificacion:", "ventana", "borrador:nueva",
    "preview-hoy:e1:11:2000-01-01");
}

beforeEach(() => { limpiarTodo(); });
afterEach(() => { limpiarTodo(); vi.useRealTimers(); });

describe("arranque en caliente: el dueño manda", () => {
  it("lo de visitante vuelve para visitante; lo de sesión no", async () => {
    fijarSesionCaliente(null, true);
    fijar("portada", { temporada: { id: 1 } });
    guardarCalienteAhora();
    expect(leerSobre().entradas?.["portada"]?.dueno).toBeNull();
    invalidar("portada");
    expect(restaurarCalientePublico()).toBe(true);
    const lector = vi.fn(async () => "red");
    expect(await obtener("portada", lector)).toEqual({ temporada: { id: 1 } });
    expect(lector).not.toHaveBeenCalled();
  });

  it("la portada pedida con sesión lleva el uid: no vuelve como visitante y sí para su dueño", async () => {
    fijarSesionCaliente("u1", true);
    fijar("portada", { temporada: { id: 1 }, mias: [1] });
    fijar("clasificacion:", { filas: [], mias: [{ posicion: 1 }] });
    guardarCalienteAhora();
    expect(leerSobre().entradas?.["portada"]?.dueno).toBe("u1");
    invalidar("portada", "clasificacion:");
    expect(restaurarCalientePublico()).toBe(false);
    expect(restaurarCalientePrivado("u1")).toBe(true);
    const lector = vi.fn(async () => "red");
    expect(await obtener("portada", lector)).toEqual({ temporada: { id: 1 }, mias: [1] });
    expect(lector).not.toHaveBeenCalled();
  });

  it("lo pedido mientras la sesión se resuelve se purga si al final no hay sesión", () => {
    fijarSesionCaliente(null, false);
    fijar("portada", { temporada: { id: 1 } });
    guardarCalienteAhora();
    expect(leerSobre().entradas?.["portada"]).toBeDefined();
    fijarSesionCaliente(null, true);
    guardarCalienteAhora();
    expect(leerSobre().entradas?.["portada"]).toBeUndefined();
  });

  it("salir borra todo lo de sesión (también portada y clasificación) y deja lo de visitante", () => {
    fijarSesionCaliente(null, true);
    fijar("portada", { de: "visitante" });
    guardarCalienteAhora();
    fijarSesionCaliente("u1", true);
    fijar("yo", { alias: "demo" });
    fijar("clasificacion:", { filas: [], mias: [1] });
    guardarCalienteAhora();
    borrarCalientePrivado();
    expect(leerSobre().entradas?.["yo"]).toBeUndefined();
    expect(leerSobre().entradas?.["clasificacion:"]).toBeUndefined();
    // De la portada solo puede quedar la copia de visitante, nunca la de sesión.
    expect(leerSobre().entradas?.["portada"]?.dueno ?? null).toBeNull();
  });

  it("cambiar de cuenta no restaura ni deja lo del anterior", async () => {
    fijarSesionCaliente("u1", true);
    fijar("mis-estrategias", [{ id: "e1" }]);
    guardarCalienteAhora();
    invalidar("mis-estrategias");
    expect(restaurarCalientePrivado("u2")).toBe(false);
    expect(leerSobre().entradas?.["mis-estrategias"]).toBeUndefined();
    const lector = vi.fn(async () => [{ id: "e2" }]);
    expect(await obtener("mis-estrategias", lector)).toEqual([{ id: "e2" }]);
  });

  it("limpiar sin sesión resuelta no deja marca que tape lo restaurado al entrar", async () => {
    fijarSesionCaliente("u1", true);
    fijar("yo", { alias: "demo" });
    guardarCalienteAhora();
    fijarSesionCaliente(null, false);
    limpiarPrivado();
    expect(restaurarCalientePrivado("u1")).toBe(true);
    const lector = vi.fn(async () => ({ alias: "red" }));
    expect(await obtener("yo", lector)).toEqual({ alias: "demo" });
  });

  it("un error en texto nunca se guarda como si fuera un dato", () => {
    fijarSesionCaliente(null, true);
    fijar("portada", "Sin conexión");
    guardarCalienteAhora();
    expect(leerSobre().entradas?.["portada"]).toBeUndefined();
  });
});

describe("arranque en caliente: 24 horas", () => {
  it("restaura una entrada de hace 12 horas con su marca original", async () => {
    const en = Date.now() - 12 * 3_600_000;
    localStorage.setItem(CLAVE_CALIENTE, JSON.stringify({
      v: 2, tumba: null,
      entradas: { portada: { en, dueno: null, datos: { vieja: true } } },
    }));
    expect(restaurarCalientePublico()).toBe(true);
    const lector = vi.fn(async () => ({ fresca: true }));
    // Con frescura amplia se lee lo restaurado sin pedir: la marca manda al revalidar.
    expect(await obtener("portada", lector, 48 * 3_600_000)).toEqual({ vieja: true });
    expect(lector).not.toHaveBeenCalled();
  });

  it("descarta entradas de hace más de 24 horas", async () => {
    localStorage.setItem(CLAVE_CALIENTE, JSON.stringify({
      v: 2, tumba: null,
      entradas: { portada: { en: Date.now() - 25 * 3_600_000, dueno: null, datos: { vieja: true } } },
    }));
    expect(restaurarCalientePublico()).toBe(false);
    const lector = vi.fn(async () => ({ fresca: true }));
    expect(await obtener("portada", lector)).toEqual({ fresca: true });
    expect(lector).toHaveBeenCalledTimes(1);
  });

  it("ventana y borrador nunca se guardan: habilitan acciones y no se actúa sobre ellos restaurados", () => {
    fijarSesionCaliente("u1", true);
    fijar("ventana", [{ id: "v1" }]);
    fijar("borrador:nueva", { id: "b1" });
    guardarCalienteAhora();
    expect(leerSobre().entradas?.["ventana"]).toBeUndefined();
    expect(leerSobre().entradas?.["borrador:nueva"]).toBeUndefined();
  });

  it("una clave con otro día de Nueva York no se restaura", async () => {
    const ayerNy = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date(Date.now() - 2 * 86_400_000));
    const clave = `preview-hoy:e1:11:${ayerNy}`;
    localStorage.setItem(CLAVE_CALIENTE, JSON.stringify({
      v: 2, tumba: null,
      entradas: { [clave]: { en: Date.now(), dueno: "u1", datos: { elegidas: [] } } },
    }));
    fijarSesionCaliente("u1", true);
    expect(restaurarCalientePrivado("u1")).toBe(false);
    guardarCalienteAhora();
    expect(leerSobre().entradas?.[clave]).toBeUndefined();
  });
});

describe("arranque en caliente: dos pestañas", () => {
  it("el borrado en otra pestaña gana: esta no lo resucita al volcar en pagehide", () => {
    fijarSesionCaliente("u1", true);
    fijar("yo", { alias: "demo" });
    guardarCalienteAhora();
    // Otra pestaña cierra sesión: quita la entrada y deja su marca de borrado.
    const sobre = leerSobre();
    delete sobre.entradas?.["yo"];
    sobre.tumba = { en: Date.now() + 1000, dueno: null };
    localStorage.setItem(CLAVE_CALIENTE, JSON.stringify(sobre));
    // Esta pestaña vuelca su copia vieja (pagehide): la marca manda.
    guardarCalienteAhora();
    expect(leerSobre().entradas?.["yo"]).toBeUndefined();
  });

  it("el cambio de cuenta en otra pestaña gana sobre el volcado de esta", () => {
    fijarSesionCaliente("u1", true);
    fijar("yo", { alias: "demo" });
    guardarCalienteAhora();
    const sobre = leerSobre();
    delete sobre.entradas?.["yo"];
    sobre.tumba = { en: Date.now() + 1000, dueno: "u1" };
    localStorage.setItem(CLAVE_CALIENTE, JSON.stringify(sobre));
    guardarCalienteAhora();
    expect(leerSobre().entradas?.["yo"]).toBeUndefined();
  });

  it("el evento storage purga la memoria de lo borrado en otra pestaña", async () => {
    fijarSesionCaliente("u1", true);
    fijar("yo", { alias: "demo" });
    guardarCalienteAhora();
    const sobre = leerSobre();
    delete sobre.entradas?.["yo"];
    sobre.tumba = { en: Date.now() + 1000, dueno: null };
    localStorage.setItem(CLAVE_CALIENTE, JSON.stringify(sobre));
    window.dispatchEvent(new StorageEvent("storage", { key: CLAVE_CALIENTE }));
    const lector = vi.fn(async () => ({ alias: "red" }));
    expect(await obtener("yo", lector)).toEqual({ alias: "red" });
    expect(lector).toHaveBeenCalledTimes(1);
  });

  it("el tamaño guardado está acotado aunque haya muchas fichas", () => {
    fijarSesionCaliente("u1", true);
    for (let i = 0; i < 40; i++) {
      fijar(`ficha:e${i}`, { id: `e${i}`, serie: "x".repeat(50_000) });
    }
    guardarCalienteAhora();
    expect((localStorage.getItem(CLAVE_CALIENTE) ?? "").length).toBeLessThanOrEqual(450_000);
  });
});
