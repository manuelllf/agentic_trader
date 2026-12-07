import type { ReactNode } from "react";
import { Platform, Pressable, StyleSheet } from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useTema } from "@/compartido/tema/useTema";

type Props = { etiqueta: string; alPulsar: () => void; children: ReactNode; deshabilitado?: boolean };

const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();

/**
 * Acción redonda de cabecera (campana, «+», «⋯», atrás), 44 × 44.
 * iOS: GlassView nativo sin overflow:hidden ni opacidad en el padre para conservar la refracción real.
 * Android: círculo sólido tonal M3.
 */
export function BotonCabecera({ etiqueta, alPulsar, children, deshabilitado = false }: Props) {
  const { color } = useTema();
  if (VIDRIO) {
    return (
      <GlassView style={styles.vidrio} glassEffectStyle="regular" isInteractive={!deshabilitado}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={etiqueta}
          accessibilityState={{ disabled: deshabilitado }}
          onPress={alPulsar}
          disabled={deshabilitado}
          hitSlop={6}
          style={[styles.interior, deshabilitado && { opacity: 0.4 }]}
        >
          {children}
        </Pressable>
      </GlassView>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={etiqueta}
      accessibilityState={{ disabled: deshabilitado }}
      onPress={alPulsar}
      disabled={deshabilitado}
      hitSlop={6}
      style={({ pressed }) => [
        styles.caja,
        { backgroundColor: color.surface2, opacity: deshabilitado ? 0.4 : pressed ? 0.7 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] },
      ]}
    >
      {children}
    </Pressable>
  );
}

/** Color del icono de cabecera: la tinta del texto en las dos plataformas (maquetas). */
export function colorIconoCabecera(color: { ink: string }): string {
  return color.ink;
}

const styles = StyleSheet.create({
  vidrio: { width: 44, height: 44, borderRadius: 22 },
  interior: { flex: 1, alignItems: "center", justifyContent: "center" },
  caja: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
