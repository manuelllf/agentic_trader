import { useMemo, useState } from "react";
import { PanResponder, StyleSheet, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";

type Props = {
  etiqueta: string;
  min: number;
  max: number;
  paso?: number;
  valor: number;
  alCambiar: (valor: number) => void;
};

const PULGAR = 28;

/**
 * Deslizador horizontal de valores en pasos. Se arrastra o se toca la pista; con lector de pantalla,
 * se sube y se baja con las acciones de accesibilidad.
 */
export function Deslizador({ etiqueta, min, max, paso = 1, valor, alCambiar }: Props) {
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
      <View style={styles.pista} pointerEvents="none">
        <View style={[styles.lleno, { backgroundColor: color.accent, width: `${fraccion * 100}%` }]} />
        <View
          style={[
            styles.pulgar,
            { left: fraccion * ancho - PULGAR / 2, backgroundColor: color.raised, borderColor: color.accent },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { minHeight: 44, justifyContent: "center" },
  pista: { height: 4, borderRadius: 2, backgroundColor: "rgba(127,127,127,0.25)", justifyContent: "center" },
  lleno: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 2 },
  pulgar: { position: "absolute", top: -(PULGAR - 4) / 2, width: PULGAR, height: PULGAR, borderRadius: PULGAR / 2, borderWidth: 2 },
});
