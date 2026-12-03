import { useLocalSearchParams } from "expo-router";
import { PantallaFicha } from "@/funciones/ficha";

export default function Ficha() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PantallaFicha id={id} />;
}
