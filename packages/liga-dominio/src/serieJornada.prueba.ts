// Datos locales de prueba: series devueltas por GET /liga/fichas/{id} sobre un Postgres desechable, con
// las jornadas 1 y 2 cerradas y la 3 en juego. Las cifras del servidor van junto a cada una.
type Fila = [string, number, number, number];
const serie = (filas: Fila[]) =>
  filas.map(([dia, estrategia, sp500, jornada]) => ({ dia, estrategia, sp500, jornada, provisional: false, salto: false }));

/** Última jornada cerrada (la 2): `liga.resultados` 11,1594 y S&P 1,9417. */
export const CERRADA = serie([
    ["2026-11-20", 0.0, 0.0, 1],
    ["2026-11-23", 0.6, 0.2, 1],
    ["2026-11-24", 1.8, 0.4, 1],
    ["2026-11-25", 1.8, 0.6, 1],
    ["2026-11-27", 11.4, 3.0, 2],
    ["2026-11-30", 9.037459, 2.0, 2],
    ["2026-12-01", 9.618676, 2.4, 2],
    ["2026-12-02", 10.818783, 2.8, 2],
    ["2026-12-03", 12.600106, 3.2, 2],
    ["2026-12-04", 23.831594, 5.0, 2],
]);

/** Jornada 3 formada y sin cierres todavía: el ranking dice 0 y 0. */
export const RECIEN = serie([
    ["2026-11-20", 0.0, 0.0, 1],
    ["2026-11-23", 0.6, 0.2, 1],
    ["2026-11-24", 1.8, 0.4, 1],
    ["2026-11-25", 1.8, 0.6, 1],
    ["2026-11-27", 11.4, 3.0, 2],
    ["2026-11-30", 9.037459, 2.0, 2],
    ["2026-12-01", 9.618676, 2.4, 2],
    ["2026-12-02", 10.818783, 2.8, 2],
    ["2026-12-03", 12.600106, 3.2, 2],
    ["2026-12-04", 23.831594, 5.0, 3],
]);

/** Jornada 3 en juego hasta el 9 de diciembre: ranking 2,8077 y S&P 0,5714. */
export const VIVA = serie([
    ["2026-11-20", 0.0, 0.0, 1],
    ["2026-11-23", 0.6, 0.2, 1],
    ["2026-11-24", 1.8, 0.4, 1],
    ["2026-11-25", 1.8, 0.6, 1],
    ["2026-11-27", 11.4, 3.0, 2],
    ["2026-11-30", 9.037459, 2.0, 2],
    ["2026-12-01", 9.618676, 2.4, 2],
    ["2026-12-02", 10.818783, 2.8, 2],
    ["2026-12-03", 12.600106, 3.2, 2],
    ["2026-12-04", 23.831594, 5.0, 3],
    ["2026-12-07", 19.735626, 4.0, 3],
    ["2026-12-08", 22.069375, 4.4, 3],
    ["2026-12-09", 27.308404, 5.6, 3],
]);
