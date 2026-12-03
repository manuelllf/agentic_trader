import { Text } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

/** Texto de error bajo un formulario. Se lee por lector de pantalla como aviso. */
export function Mensaje({ texto }: { texto: string | null }) {
  const { color, medidas } = useTema();
  if (!texto) return null;
  return (
    <Text accessibilityRole="alert" style={{ color: color.bad, fontSize: medidas.infoSize, lineHeight: 18 }}>
      {texto}
    </Text>
  );
}
