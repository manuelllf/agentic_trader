import { useLocalSearchParams } from "expo-router";
import { PantallaVentana } from "@/funciones/mias";

export default function Ventana() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PantallaVentana id={id} />;
}
