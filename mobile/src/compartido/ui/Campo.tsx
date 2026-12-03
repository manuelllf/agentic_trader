import { StyleSheet, TextInput, type TextInputProps } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

/** Campo de texto como caja visible, sin etiqueta encima: el texto de ayuda va en el propio marcador. */
export function Campo({ style, ...resto }: TextInputProps) {
  const { color, medidas } = useTema();
  return (
    <TextInput
      placeholderTextColor={color.muted}
      autoCapitalize="none"
      autoCorrect={false}
      {...resto}
      style={[
        styles.caja,
        { color: color.ink, backgroundColor: color.surface, borderColor: color.line2, borderRadius: medidas.controlRadius, fontSize: medidas.controlFont },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  caja: { minHeight: 44, paddingHorizontal: 12, borderWidth: StyleSheet.hairlineWidth },
});
