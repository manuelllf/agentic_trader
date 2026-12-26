import type { ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

export type PropsBoton = {
  texto: string;
  onPress: () => void;
  deshabilitado?: boolean;
  /** Botón en pastilla (compatibilidad con llamadas previas; ahora todos son pastilla de radio 25/20). */
  pastilla?: boolean;
  /** Botón secundario (maqueta `.btn.s`): fondo `accentBg`, tinta `accent` (o rojo sin fondo si es `peligro`). */
  secundario?: boolean;
  /** Acción destructiva en rojo sin fondo (maqueta `.btn.p`). */
  peligro?: boolean;
  /** Botón neutro (maqueta `.btn.n`): fondo `surface2`, tinta `ink`. */
  neutro?: boolean;
  /** Botón compacto (maqueta `.btn.c`): 40 de alto, ancho al contenido y texto de 15. */
  compacto?: boolean;
  /** Marca opcional a la izquierda del texto, en fila. */
  icono?: ReactNode;
  /** Nombre accesible cuando el texto solo no distingue este botón de otros iguales. */
  accessibilityLabel?: string;
};

const ANDROID = Platform.OS === "android";

/** Botón de acción (`.btn` de la maqueta): 50 de alto, radio 25, variantes principal, secundario, neutro y peligro. */
export function Boton({
  texto,
  onPress,
  deshabilitado = false,
  secundario = false,
  peligro = false,
  neutro = false,
  compacto = false,
  icono,
  accessibilityLabel,
}: PropsBoton) {
  const { color, esquema } = useTema();
  const alto = compacto ? 40 : 50;
  const radio = compacto ? 20 : 25;

  let fondo: string;
  let tinta: string;
  if (deshabilitado) {
    fondo = peligro ? "transparent" : color.surface2;
    tinta = color.muted;
  } else if (peligro) {
    fondo = "transparent";
    tinta = color.bad;
  } else if (neutro) {
    fondo = color.surface2;
    tinta = color.ink;
  } else if (secundario) {
    fondo = color.accentBg;
    tinta = color.accent;
  } else {
    fondo = color.btn;
    tinta = color.btnInk;
  }

  const ripple =
    !deshabilitado && ANDROID
      ? {
          color:
            !peligro && !neutro && !secundario
              ? esquema === "oscuro"
                ? "rgba(3,17,15,0.22)"
                : "rgba(255,255,255,0.28)"
              : color.accentBg,
          borderless: false,
        }
      : undefined;

  return (
    <View style={[styles.marco, !compacto && styles.anchoCompleto, { borderRadius: radio, backgroundColor: fondo }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled: deshabilitado }}
        disabled={deshabilitado}
        onPress={onPress}
        android_ripple={ripple}
        style={({ pressed }) => [
          styles.base,
          icono ? styles.conIcono : null,
          { minHeight: alto, paddingHorizontal: compacto ? 16 : 20 },
          !ANDROID && pressed && !deshabilitado && styles.pulsadoIos,
        ]}
      >
        {icono}
        <Text
          numberOfLines={1}
          style={[styles.texto, { color: tinta, fontSize: compacto ? 15 : 17 }]}
        >
          {texto}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  marco: { overflow: "hidden" },
  anchoCompleto: { width: "100%" },
  base: { alignItems: "center", justifyContent: "center" },
  conIcono: { flexDirection: "row", gap: 8 },
  pulsadoIos: { opacity: 0.7 },
  texto: { fontWeight: "600", textAlign: "center" },
});
