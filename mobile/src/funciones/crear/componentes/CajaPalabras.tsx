import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";

type Props = {
  valor: string;
  alCambiar: (texto: string) => void;
  placeholder: string;
  textoBoton: string;
  alEnviar: () => void;
  quedan: number | null;
  enEstrategia?: boolean;
  compacta?: boolean;
  ocupado?: boolean;
  /** Deja que la caja y su campo absorban el alto restante de la pantalla. */
  crece?: boolean;
};

/** Caja de texto con contador de usos (solo con 10 o menos) y botón de acción (maqueta `.caja`). */
export function CajaPalabras({
  valor,
  alCambiar,
  placeholder,
  textoBoton,
  alEnviar,
  quedan,
  enEstrategia = false,
  compacta = false,
  ocupado = false,
  crece = false,
}: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const [foco, setFoco] = useState(false);

  const sinUsos = quedan !== null && quedan <= 0;
  const deshabilitado = ocupado || !valor.trim() || sinUsos;
  const mostrarContador = quedan !== null && quedan <= 10;

  return (
    <View
      style={[
        styles.caja,
        crece && styles.cajaCrece,
        {
          backgroundColor: color.surface,
          borderColor: foco ? color.accent : color.line2,
          borderWidth: foco ? 2 : 1.5,
        },
      ]}
    >
      <TextInput
        value={valor}
        onChangeText={alCambiar}
        onFocus={() => setFoco(true)}
        onBlur={() => setFoco(false)}
        multiline
        maxLength={300}
        editable={!ocupado}
        textAlignVertical="top"
        placeholder={placeholder}
        placeholderTextColor={color.muted}
        accessibilityLabel={placeholder}
        style={[
          styles.entrada,
          compacta ? styles.entradaCompacta : styles.entradaGrande,
          crece && styles.entradaCrece,
          { color: color.ink },
        ]}
      />
      <View style={styles.pie}>
        <Text style={[styles.contador, { color: color.muted }]}>
          {mostrarContador
            ? t(enEstrategia ? "app_crear_quedan_estrategia" : "app_crear_quedan_mes", { count: Math.max(0, quedan) })
            : ""}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: deshabilitado }}
          disabled={deshabilitado}
          onPress={alEnviar}
          style={({ pressed }) => [
            styles.boton,
            {
              backgroundColor: deshabilitado ? color.surface2 : color.btn,
              opacity: pressed && !deshabilitado ? 0.78 : 1,
            },
          ]}
        >
          <Text style={[styles.botonTexto, { color: deshabilitado ? color.muted : color.btnInk }]}>
            {textoBoton}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { borderRadius: 22, paddingTop: 14, paddingBottom: 10, paddingLeft: 16, paddingRight: 10 },
  cajaCrece: { flexGrow: 1 },
  entrada: { padding: 0, paddingRight: 6, fontWeight: "500" },
  entradaGrande: { minHeight: 112, fontSize: 20, lineHeight: 27 },
  entradaCompacta: { minHeight: 54, fontSize: 18, lineHeight: 25 },
  entradaCrece: { flexGrow: 1 },
  pie: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 8 },
  contador: { fontSize: 13, lineHeight: 18, flex: 1 },
  boton: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  botonTexto: { fontSize: 15, fontWeight: "600" },
});
