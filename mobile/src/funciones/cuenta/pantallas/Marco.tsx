import { useState, type ComponentProps, type ReactNode } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";

export { Pie } from "@/compartido/ui/Pie";

type Props = {
  titulo: string;
  /** Acción a la derecha de la cabecera (Guardar, Listo…). Se desactiva con `desactivada`. */
  accion?: { texto: string; onPress: () => void; desactivada?: boolean };
  children: ReactNode;
  /** Las pantallas con pestañas abajo dejan sitio para la barra. */
  conBarra?: boolean;
};

/** Marco de las pantallas de Cuenta: cabecera nativa con volver, título y el contenido. */
export function MarcoCuenta({ titulo, accion, children, conBarra = false }: Props) {
  return (
    <PaginaDetalle titulo={titulo} accion={accion} conBarra={conBarra}>
      {children}
    </PaginaDetalle>
  );
}

type CampoProps = ComponentProps<typeof TextInput> & {
  derecha?: ReactNode;
};

/** Campo de entrada de la maqueta (`.cam`): fondo `surface2`, radio 14, alto 50 y borde petróleo al enfocar. */
export function CampoCuenta({ derecha, style, onFocus, onBlur, ...resto }: CampoProps) {
  const { color } = useTema();
  const [foco, setFoco] = useState(false);
  return (
    <View
      style={[
        styles.caja,
        {
          backgroundColor: color.surface2,
          borderColor: foco ? color.accent : "transparent",
        },
      ]}
    >
      <TextInput
        placeholderTextColor={color.muted}
        autoCapitalize="none"
        autoCorrect={false}
        {...resto}
        onFocus={(e) => {
          setFoco(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFoco(false);
          onBlur?.(e);
        }}
        style={[styles.campo, { color: color.ink }, style]}
      />
      {derecha}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingLeft: 14,
    paddingRight: 6,
  },
  campo: {
    flex: 1,
    fontSize: 17,
    paddingVertical: 12,
  },
});
