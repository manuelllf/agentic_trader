import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, StyleSheet } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Props = { alto?: number | `${number}%`; ancho?: number | `${number}%`; radio?: number };

/** Bloque de carga que sustituye a los spinners. Sin animación si el sistema pide menos movimiento. */
export function Esqueleto({ alto = 16, ancho = "100%", radio }: Props) {
  const { color, medidas } = useTema();
  const [opacidad] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    let ciclo: Animated.CompositeAnimation | undefined;
    let vigente = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reducir) => {
      if (!vigente || reducir) return;
      ciclo = Animated.loop(Animated.sequence([
        Animated.timing(opacidad, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacidad, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]));
      ciclo.start();
    });
    return () => {
      vigente = false;
      ciclo?.stop();
    };
  }, [opacidad]);
  return <Animated.View style={[styles.bloque, { height: alto, width: ancho, borderRadius: radio ?? medidas.controlRadius, backgroundColor: color.surface2, opacity: opacidad }]} />;
}

const styles = StyleSheet.create({ bloque: {} });
