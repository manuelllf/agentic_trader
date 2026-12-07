import { useMemo, useState } from "react";
import { PanResponder, StyleSheet, View } from "react-native";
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

  const gesto = useMemo(() => {
    const desde = (x: number) => {
      if (ancho <= 0 || !Number.isFinite(x)) return;
      const f = Math.min(1, Math.max(0, x / ancho));
      const redondeado = Math.round((f * (maxSeguro - minSeguro)) / pasoSeguro) * pasoSeguro + minSeguro;
      const nuevo = Math.min(maxSeguro, Math.max(minSeguro, Number(redondeado.toFixed(6))));
      if (nuevo !== valorSeguro) hapticaSeleccion();
      alCambiar(nuevo);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => desde(e.nativeEvent.locationX),
      onPanResponderMove: (e) => desde(e.nativeEvent.locationX),
    });
  }, [ancho, minSeguro, maxSeguro, pasoSeguro, valorSeguro, alCambiar]);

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
