import { StyleSheet } from "react-native";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Button, Host, Text as SwiftText } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  buttonBorderShape,
  buttonStyle,
  controlSize,
  disabled,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useTema } from "@/compartido/tema/useTema";
import type { PropsBoton } from "@/compartido/ui/Boton";

export type { PropsBoton };

const VIDRIO = isLiquidGlassAvailable();

/**
 * Botón nativo de iOS (SwiftUI `Button`): `glassProminent` teñido de petróleo para el principal y `glass`
 * para neutro, secundario y peligro (en rojo). En iOS < 26 usa `borderedProminent` / `bordered` / `borderless`.
 */
export function Boton({
  texto,
  onPress,
  deshabilitado = false,
  secundario = false,
  peligro = false,
  neutro = false,
  compacto = false,
  accessibilityLabel: etiqueta,
}: PropsBoton) {
  const { color, esquema } = useTema();
  const alto = compacto ? 40 : 50;
  const esPrincipal = !secundario && !peligro && !neutro;

  const estilo = VIDRIO
    ? esPrincipal
      ? "glassProminent"
      : "glass"
    : esPrincipal
      ? "borderedProminent"
      : peligro
        ? "borderless"
        : "bordered";

  const colorTinte = peligro ? color.bad : esPrincipal || secundario ? color.accent : undefined;
  const colorTexto = deshabilitado
    ? undefined
    : esPrincipal
      ? color.btnInk
      : peligro
        ? color.bad
        : secundario
          ? color.accent
          : color.ink;

  const modsBoton = [
    buttonStyle(estilo),
    buttonBorderShape("capsule"),
    controlSize(compacto ? "regular" : "large"),
    ...(colorTinte ? [tint(colorTinte)] : []),
    ...(etiqueta ? [accessibilityLabel(etiqueta)] : []),
    disabled(deshabilitado),
  ];

  const modsTexto = [
    font({ size: compacto ? 15 : 17, weight: "semibold" }),
    lineLimit(1),
    ...(colorTexto ? [foregroundStyle(colorTexto)] : []),
    ...(compacto ? [] : [frame({ maxWidth: Infinity })]),
    // El estilo de cristal añade su propio margen vertical: 14,5 por lado en grande y 7 en compacto.
    frame({ height: alto - (compacto ? 14 : 29) }),
  ];

  return (
    <Host
      colorScheme={esquema === "oscuro" ? "dark" : "light"}
      seedColor={color.accent}
      matchContents={compacto ? { horizontal: true } : undefined}
      style={[styles.host, { height: alto }, !compacto && styles.anchoCompleto]}
    >
      <Button
        role={peligro ? "destructive" : "default"}
        onPress={onPress}
        modifiers={modsBoton}
      >
        <SwiftText modifiers={modsTexto}>{texto}</SwiftText>
      </Button>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: { justifyContent: "center" },
  anchoCompleto: { width: "100%" },
});
