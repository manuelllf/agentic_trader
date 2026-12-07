import { Platform, Switch } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

export type PropsInterruptor = {
  valor: boolean;
  alCambiar: (valor: boolean) => void;
  etiqueta?: string;
  deshabilitado?: boolean;
};

const IOS = Platform.OS === "ios";

/** Interruptor nativo: `UISwitch` teñido de petróleo en iOS (Liquid Glass en iOS 26+) y Material 3 en Android. */
export function Interruptor({ valor, alCambiar, etiqueta, deshabilitado = false }: PropsInterruptor) {
  const { color, esquema } = useTema();
  const pistaInactivaIos = esquema === "oscuro" ? "rgba(255,255,255,0.16)" : "rgba(120,120,128,0.16)";

  return (
    <Switch
      value={valor}
      onValueChange={alCambiar}
      disabled={deshabilitado}
      accessibilityLabel={etiqueta}
      trackColor={{ false: IOS ? pistaInactivaIos : color.surface2, true: color.accent }}
      thumbColor={IOS ? undefined : valor ? color.onAccent : color.muted}
      ios_backgroundColor={pistaInactivaIos}
    />
  );
}
