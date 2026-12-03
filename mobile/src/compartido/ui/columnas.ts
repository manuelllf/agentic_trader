import { useWindowDimensions } from "react-native";
import { columnasPara } from "./columnasPara";

/** Número de columnas según el ancho disponible de la ventana. */
export function useColumnas(): number {
  const { width } = useWindowDimensions();
  return columnasPara(width);
}
