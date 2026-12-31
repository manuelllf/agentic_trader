import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/liga/pantallas/PantallaLiga.tsx"), "utf8");

describe("reorden animado de la Liga", () => {
  it("solo el Segmento de semana y clasificación avisa del cambio de vista", () => {
    const alElegir = codigo.slice(codigo.indexOf("alElegir={"), codigo.indexOf("alElegir={") + 300);
    expect(alElegir).toContain("reorden.alCambiarVista()");
    expect(alElegir).toContain("setVista(v)");
  });

  it("ciclar la métrica no reordena, solo cambia la cifra", () => {
    const ciclar = codigo.slice(codigo.indexOf("const ciclarSemana"), codigo.indexOf("const abrirEstrategia"));
    expect(ciclar).not.toContain("alCambiarVista");
    expect(ciclar).toContain("setDatoSemana");
    expect(ciclar).toContain("setDatoTabla");
  });
});

describe("jornada formada que aún no empieza (móvil)", () => {
  const tarjeta = readFileSync(join(process.cwd(), "src/funciones/liga/componentes/TarjetaJornadas.tsx"), "utf8");
  const filaLiga = readFileSync(join(process.cwd(), "src/funciones/liga/componentes/FilaLiga.tsx"), "utf8");

  it("la semana se decide con el arranque de Nueva York, no solo con que exista la formada", () => {
    expect(codigo).toContain("jornadaEmpezada(");
    expect(codigo).toContain("pendiente: !empezada");
  });

  it("la tarjeta dice cuándo empieza y el cero no pinta la marca en verde", () => {
    expect(tarjeta).toContain("app_liga_jornadas_estado_pendiente");
    expect(tarjeta).not.toContain("jornada.sp >= 0");
  });

  it("la columna pendiente usa el detalle de la en juego, no el de la última cerrada", () => {
    expect(codigo).toContain("detalleEnJuego");
    expect(codigo).toContain("useJornada(!empezada && enJuego ? enJuego.id : undefined)");
  });

  it("la tarjeta fuerza la marca neutra cuando la jornada está pendiente", () => {
    expect(tarjeta).toContain("jornada.pendiente ? color.line2");
  });

  it("la app se entera de las 9:30 con la pantalla abierta (reloj por minuto)", () => {
    expect(codigo).toContain("jornadaEmpezada(enJuego.dia_inicio, ahora)");
    expect(codigo).toContain("setInterval");
  });

  it("la tarjeta no mezcla la en juego de otra temporada con las cerradas visibles", () => {
    expect(codigo).toContain("enJuego.temporada_id === portada.data?.temporada.id");
    expect(codigo).toContain("mismaTemporada");
  });

  it("el puesto 1 solo va dorado cuando es primero de verdad (prop primero)", () => {
    expect(filaLiga).not.toContain("posicion === 1 ? color.brass");
    expect(filaLiga).toContain("primero");
    expect(codigo).toContain("primero=");
  });
});
