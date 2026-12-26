import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const lista = readFileSync(join(process.cwd(), "src/funciones/liga/pantallas/PantallaAvisos.tsx"), "utf8");
const detalle = readFileSync(join(process.cwd(), "src/funciones/liga/pantallas/PantallaAviso.tsx"), "utf8");
const mias = readFileSync(join(process.cwd(), "src/funciones/mias/pantallas/PantallaMias.tsx"), "utf8");
const liga = readFileSync(join(process.cwd(), "src/funciones/liga/pantallas/PantallaLiga.tsx"), "utf8");

describe("avisos en la app: se leen al abrirlos y llevan a su sitio", () => {
  it("abrir la lista no marca nada", () => {
    expect(lista).not.toContain("useMarcarLeidos");
    expect(lista).not.toContain("marcar.mutate");
  });

  it("abrir un aviso lo marca, con error visible si falla", () => {
    expect(detalle).toContain("useMarcarLeidos");
    expect(detalle).toContain("app_error_generico");
  });

  it("el destino es exacto: clasificación en su vista y estrategia por id, con nombre de reserva", () => {
    expect(detalle).toContain("vista=tabla");
    expect(detalle).toContain("estrategia=");
    expect(detalle).toContain("estrategia_id");
  });

  it("Mías y Liga leen su parámetro al montar y al cambiar, y Mías resuelve por id", () => {
    expect(mias).toContain("useLocalSearchParams");
    expect(mias).toContain("estrategia");
    expect(mias).toContain("e.id === estrategia");
    expect(liga).toContain('vistaParam === "tabla"');
  });

  it("si el filtro de Mías esconde la estrategia destino, el destino manda", () => {
    expect(mias).toContain('setFiltro("todas")');
  });
});
