import { describe, expect, it } from "vitest";
import type { JornadaDetalle, Portada } from "@/lib/liga/api";
import { misDeLaJornada } from "./misDeLaJornada";

const escudo = { forma: "circulo" as const, dibujo: "liso" as const, color1: "#0B6E68", color2: "#0B6E68", iniciales: "AB" };

const fila = (nombre: string, autor: string | null, extra: Partial<JornadaDetalle["filas"][number]> = {}) => ({
  equipo: { id: `id-${nombre}`, nombre, escudo, casa: null, autor },
  rentabilidad: 1,
  dif_sp: 0.5,
  serie: [0, 1],
  ...extra,
});

const portada = (enJuego: Portada["en_juego"]): Portada => ({
  temporada: null, proxima: null, en_juego: enJuego, ultima_cerrada: null,
});

const jornadaCon = (filas: JornadaDetalle["filas"]): JornadaDetalle => ({
  jornada: {
    id: 9, temporada_id: 1, numero: 9, dia_inicio: "2026-12-21", dia_fin: "2026-12-25",
    cierre_inscripcion: "2026-12-20", estado: "en_juego", sp_rentabilidad: 0.6,
  },
  total: filas.length,
  filas,
});

const enJuego = {
  id: 9, temporada_id: 1, numero: 9, dia_inicio: "2026-12-21", dia_fin: "2026-12-25",
  cierre_inscripcion: "2026-12-20", estado: "en_juego", sp_rentabilidad: 0.6,
};

describe("misDeLaJornada", () => {
  it("conserva el orden de la clasificación, descarta la casa y las ajenas, y cuenta el total", () => {
    const jornada = jornadaCon([
      fila("Casa", "mia", { equipo: { id: "casa", nombre: "Casa", escudo, casa: "alpha", autor: "mia" } }),
      fila("Una", "mia", { dif_sp: 1.4 }),
      fila("Ajena", "otro"),
      fila("Dos", "mia", { dif_sp: -0.8 }),
      fila("Tres", "mia", { dif_sp: 0.1 }),
      fila("Cuatro", "mia", { dif_sp: null }),
      fila("Cinco", "mia"),
      fila("Seis", "mia"),
      fila("Siete", "mia"),
    ]);
    const datos = misDeLaJornada(portada(enJuego), jornada, "mia");
    expect(datos?.numero).toBe(9);
    expect(datos?.total).toBe(7);
    expect(datos?.filas.map((f) => f.nombre)).toEqual(["Una", "Dos", "Tres", "Cuatro", "Cinco", "Seis", "Siete"]);
    expect(datos?.filas.map((f) => f.dif)).toEqual([1.4, -0.8, 0.1, null, 0.5, 0.5, 0.5]);
    expect(datos?.filas[0].id).toBe("id-Una");
  });

  it("con cinco exactas no hay más que cinco", () => {
    const jornada = jornadaCon(["A", "B", "C", "D", "E"].map((n) => fila(n, "mia")));
    const datos = misDeLaJornada(portada(enJuego), jornada, "mia");
    expect(datos?.total).toBe(5);
    expect(datos?.filas).toHaveLength(5);
  });

  it.each([
    ["portada con error", "error de red", jornadaCon([fila("Una", "mia")]), "mia"],
    ["portada sin jornada en juego", portada(null), jornadaCon([fila("Una", "mia")]), "mia"],
    ["jornada con error", portada(enJuego), "error de red", "mia"],
    ["jornada sin cargar", portada(enJuego), undefined, "mia"],
    ["sin sesión", portada(enJuego), jornadaCon([fila("Una", "mia")]), null],
    ["alias vacío", portada(enJuego), jornadaCon([fila("Una", "mia")]), ""],
  ])("sin bloque con %s", (_caso, p, j, alias) => {
    expect(misDeLaJornada(p as Portada, j as JornadaDetalle, alias as string | null)).toBeNull();
  });

  it("una fila sin rentabilidad no cuenta ni rompe el resto", () => {
    const jornada = jornadaCon([
      fila("SinCifra", "mia", { rentabilidad: null }),
      fila("ConCifra", "mia"),
    ]);
    const datos = misDeLaJornada(portada(enJuego), jornada, "mia");
    expect(datos?.total).toBe(1);
    expect(datos?.filas.map((f) => f.nombre)).toEqual(["ConCifra"]);
  });

  it("una fila sin id no cuenta: la de invitado no tiene ficha a la que enlazar", () => {
    const jornada = jornadaCon([
      fila("SinId", "mia", { equipo: { id: null, nombre: "SinId", escudo, casa: null, autor: "mia" } }),
      fila("ConId", "mia"),
    ]);
    const datos = misDeLaJornada(portada(enJuego), jornada, "mia");
    expect(datos?.total).toBe(1);
    expect(datos?.filas.map((f) => f.nombre)).toEqual(["ConId"]);
    const soloSinId = jornadaCon([
      fila("SinId", "mia", { equipo: { id: null, nombre: "SinId", escudo, casa: null, autor: "mia" } }),
    ]);
    expect(misDeLaJornada(portada(enJuego), soloSinId, "mia")).toBeNull();
  });

  it("sin estrategias tuyas con cifra no hay bloque", () => {
    expect(misDeLaJornada(portada(enJuego), jornadaCon([fila("Ajena", "otro")]), "mia")).toBeNull();
  });
});
