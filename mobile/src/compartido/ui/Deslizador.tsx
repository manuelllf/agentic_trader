import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, View, type GestureResponderEvent, type PanResponderGestureState } from "react-native";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";

export type PropsDeslizador = {
  etiqueta: string;
  min: number;
  max: number;
  paso?: number;
  valor: number;
  alCambiar: (valor: number) => void;
};

const PULGAR = 28;

/** Posición a valor en pasos; sin ancho medido o con x no finita no hay valor. */
export function valorDesdePosicion(x: number, ancho: number, minSeguro: number, maxSeguro: number, pasoSeguro: number): number | null {
  if (ancho <= 0 || !Number.isFinite(x)) return null;
  const f = Math.min(1, Math.max(0, x / ancho));
  const redondeado = Math.round((f * (maxSeguro - minSeguro)) / pasoSeguro) * pasoSeguro + minSeguro;
  return Math.min(maxSeguro, Math.max(minSeguro, Number(redondeado.toFixed(6))));
}

/** Solo un gesto más vertical que horizontal cede el responder al ScrollView. */
export function gestoEsVertical(dx: number, dy: number): boolean {
  return Number.isFinite(dx) && Number.isFinite(dy) && Math.abs(dy) > Math.abs(dx);
}

/** Emite solo si el paso cambia respecto al último valor emitido o recibido. */
export function aplicarPosicion(
  ultimo: { current: number },
  x: number,
  ancho: number,
  minSeguro: number,
  maxSeguro: number,
  pasoSeguro: number,
  alCambiar: (valor: number) => void,
  haptica: () => void = hapticaSeleccion,
) {
  const nuevo = valorDesdePosicion(x, ancho, minSeguro, maxSeguro, pasoSeguro);
  if (nuevo === null || nuevo === ultimo.current) return;
  ultimo.current = nuevo;
  haptica();
  alCambiar(nuevo);
}

export function configuracionGesto(manejarPosicion: (x: number) => void): Parameters<typeof PanResponder.create>[0] {
  return {
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onShouldBlockNativeResponder: () => true,
    onPanResponderTerminationRequest: (_e: GestureResponderEvent, g: PanResponderGestureState) => gestoEsVertical(g.dx, g.dy),
    onPanResponderGrant: (e: GestureResponderEvent) => manejarPosicion(e.nativeEvent.locationX),
    onPanResponderMove: (e: GestureResponderEvent) => manejarPosicion(e.nativeEvent.locationX),
  };
}

/**
 * Deslizador horizontal en pasos (maqueta `input[type=range]`): pista de 5 dp en acento y pulgar blanco de 28.
 * En iOS se usa `Deslizador.ios.tsx` con el `Slider` nativo de SwiftUI (`@expo/ui`).
 */
export function Deslizador({ etiqueta, min, max, paso = 1, valor, alCambiar }: PropsDeslizador) {
  const { color } = useTema();
  const [ancho, setAncho] = useState(0);

  const minSeguro = Number.isFinite(min) ? min : 0;
  const maxSeguro = Number.isFinite(max) && max >= minSeguro ? max : minSeguro;
  const pasoSeguro = Number.isFinite(paso) && paso > 0 ? paso : 1;
  const valorSeguro = Number.isFinite(valor) ? Math.min(maxSeguro, Math.max(minSeguro, valor)) : minSeguro;

  // Los refs guardan lo que cambia: el PanResponder se crea una sola vez y lee lo último sin recrearse al cambiar valor.
  const datos = useRef({ ancho, minSeguro, maxSeguro, pasoSeguro, alCambiar });
  useEffect(() => {
    datos.current = { ancho, minSeguro, maxSeguro, pasoSeguro, alCambiar };
  }, [ancho, minSeguro, maxSeguro, pasoSeguro, alCambiar]);
  const ultimo = useRef(valorSeguro);
  useEffect(() => {
    ultimo.current = valorSeguro;
  }, [valorSeguro]);

  const gesto = useMemo(
    () =>
      PanResponder.create(
        // eslint-disable-next-line react-hooks/refs -- el handler lee los refs solo cuando llega el gesto
        configuracionGesto((x) => {
          const d = datos.current;
          aplicarPosicion(ultimo, x, d.ancho, d.minSeguro, d.maxSeguro, d.pasoSeguro, d.alCambiar);
        }),
      ),
    [],
  );

  const fraccion = maxSeguro === minSeguro ? 0 : Math.min(1, Math.max(0, (valorSeguro - minSeguro) / (maxSeguro - minSeguro)));
  const limite = Math.max(0, ancho - PULGAR);

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={etiqueta}
      accessibilityValue={{ min: minSeguro, max: maxSeguro, now: valorSeguro }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "increment") alCambiar(Math.min(maxSeguro, valorSeguro + pasoSeguro));
        else alCambiar(Math.max(minSeguro, valorSeguro - pasoSeguro));
      }}
      onLayout={(e) => setAncho(e.nativeEvent.layout.width)}
      style={styles.caja}
      {...gesto.panHandlers}
    >
      <View style={[styles.pista, { backgroundColor: color.line2 }]} pointerEvents="none">
        <View style={[styles.lleno, { backgroundColor: color.accent, width: `${fraccion * 100}%` }]} />
        <View style={[styles.pulgar, { left: fraccion * limite }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { minHeight: 44, justifyContent: "center" },
  pista: { height: 5, borderRadius: 3, justifyContent: "center" },
  lleno: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 3 },
  pulgar: {
    position: "absolute",
    top: -(PULGAR - 5) / 2,
    width: PULGAR,
    height: PULGAR,
    borderRadius: PULGAR / 2,
    backgroundColor: "#FFFFFF",
    elevation: 3,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
});
