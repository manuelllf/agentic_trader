import { useState } from "react";
import { StyleSheet, TextInput, type TextInputProps } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

/**
 * Campo de texto como caja visible, sin etiqueta encima: el texto de ayuda va en el propio marcador.
 * Al enfocarlo, el borde pasa al acento (maqueta `.ac-campo:focus-within`).
 */
export function Campo({ style, onFocus, onBlur, ...resto }: TextInputProps) {
  const { color, medidas } = useTema();
  const [foco, setFoco] = useState(false);
  return (
    <TextInput
      placeholderTextColor={color.muted}
      autoCapitalize="none"
      autoCorrect={false}
      {...resto}
      onFocus={(e) => { setFoco(true); onFocus?.(e); }}
      onBlur={(e) => { setFoco(false); onBlur?.(e); }}
      style={[
        styles.caja,
        {
          color: color.ink,
          backgroundColor: color.surface,
          borderColor: foco ? color.accent : color.line2,
          borderWidth: foco ? 1.5 : StyleSheet.hairlineWidth,
          borderRadius: medidas.controlRadius,
          fontSize: medidas.controlFont,
        },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  caja: { minHeight: 44, paddingHorizontal: 12 },
});
