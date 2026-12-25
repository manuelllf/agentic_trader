import { describe, expect, it, vi } from "vitest";
import type { GestureResponderEvent, PanResponderGestureState } from "react-native";
import { aplicarPosicion, configuracionGesto, gestoEsVertical, valorDesdePosicion } from "./Deslizador";

vi.mock("react-native", () => ({
  PanResponder: { create: (config: unknown) => ({ panHandlers: {}, config }) },
  StyleSheet: { create: (estilos: unknown) => estilos },
  View: () => null,
}));
vi.mock("@/compartido/tema/useTema", () => ({ useTema: () => ({ color: { line2: "#000", accent: "#000" } }) }));
vi.mock("@/compartido/ui/haptica", () => ({ hapticaSeleccion: () => {} }));

type Datos = { ancho: number; minSeguro: number; maxSeguro: number; pasoSeguro: number };

function arrastrar(datos: Datos, valorInicial: number, posiciones: number[]) {
  const estado = { current: valorInicial };
  const emitidos: number[] = [];
  const haptica = vi.fn();
  for (const x of posiciones) {
    aplicarPosicion(estado, x, datos.ancho, datos.minSeguro, datos.maxSeguro, datos.pasoSeguro, (v) => emitidos.push(v), haptica);
  }
  return { emitidos, hapticas: haptica.mock.calls.length };
}

describe("valorDesdePosicion", () => {
  it("convierte la posición a paso y acota a min y max", () => {
    expect(valorDesdePosicion(150, 300, 5, 50, 1)).toBe(28);
    expect(valorDesdePosicion(-40, 300, 0, 7, 1)).toBe(0);
    expect(valorDesdePosicion(350, 300, 0, 7, 1)).toBe(7);
    expect(valorDesdePosicion(Number.NaN, 300, 0, 7, 1)).toBeNull();
  });

  it("si el ancho no se ha medido no hay valor", () => {
    expect(valorDesdePosicion(50, 0, 0, 100, 1)).toBeNull();
  });
});

describe("arrastre sin emisiones repetidas", () => {
  it("HojaRegla PER: solo emite cuando cambia el paso", () => {
    const r = arrastrar({ ancho: 300, minSeguro: 5, maxSeguro: 50, pasoSeguro: 1 }, 20, [100, 101, 102, 150, 200, 250]);
    expect(r.emitidos).toEqual([28, 35, 43]);
    expect(r.hapticas).toBe(3);
  });

  it("ControlesTamano: fuera de rango acota y no repite el extremo", () => {
    const r = arrastrar({ ancho: 300, minSeguro: 0, maxSeguro: 7, pasoSeguro: 1 }, 2, [-40, 0, 150, 350]);
    expect(r.emitidos).toEqual([0, 4, 7]);
  });

  it("HojaPrioridad: los micromovimientos en el mismo paso no emiten", () => {
    const r = arrastrar({ ancho: 300, minSeguro: 0, maxSeguro: 100, pasoSeguro: 5 }, 25, [75, 76, 77, 78, 90]);
    expect(r.emitidos).toEqual([30]);
    expect(r.hapticas).toBe(1);
  });

  it("ancho 0: no emite ni da háptica", () => {
    const r = arrastrar({ ancho: 0, minSeguro: 0, maxSeguro: 100, pasoSeguro: 1 }, 10, [50, 100]);
    expect(r.emitidos).toEqual([]);
    expect(r.hapticas).toBe(0);
  });

  it("min igual a max: el valor no cambia y no emite", () => {
    const r = arrastrar({ ancho: 300, minSeguro: 10, maxSeguro: 10, pasoSeguro: 1 }, 10, [0, 150, 300]);
    expect(r.emitidos).toEqual([]);
    expect(r.hapticas).toBe(0);
  });
});

describe("gesto frente al ScrollView", () => {
  const evento = (locationX: number) => ({ nativeEvent: { locationX } }) as unknown as GestureResponderEvent;
  const gesto = (dx: number, dy: number) => ({ dx, dy }) as unknown as PanResponderGestureState;

  it("un gesto horizontal no cede el responder y bloquea al nativo", () => {
    const cfg = configuracionGesto(() => {});
    expect(cfg.onShouldBlockNativeResponder?.(evento(0), gesto(0, 0))).toBe(true);
    expect(cfg.onPanResponderTerminationRequest?.(evento(0), gesto(80, 4))).toBe(false);
  });

  it("un gesto vertical cede el responder para que la hoja desplace", () => {
    const cfg = configuracionGesto(() => {});
    expect(cfg.onPanResponderTerminationRequest?.(evento(0), gesto(4, 80))).toBe(true);
    expect(gestoEsVertical(0, 0)).toBe(false);
    expect(gestoEsVertical(10, 10)).toBe(false);
    expect(gestoEsVertical(5, 10)).toBe(true);
  });

  it("grant y move reenvían locationX una sola vez por evento", () => {
    const posiciones: number[] = [];
    const cfg = configuracionGesto((x) => posiciones.push(x));
    expect(cfg.onStartShouldSetPanResponder?.(evento(0), gesto(0, 0))).toBe(true);
    expect(cfg.onMoveShouldSetPanResponder?.(evento(0), gesto(0, 0))).toBe(true);
    cfg.onPanResponderGrant?.(evento(150), gesto(0, 0));
    cfg.onPanResponderMove?.(evento(200), gesto(50, 0));
    expect(posiciones).toEqual([150, 200]);
  });
});
