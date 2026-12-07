import { useLocalSearchParams } from "expo-router";
import { PantallaFicha } from "@/funciones/ficha";

export default function Ficha() {
  const { id, desde } = useLocalSearchParams<{ id: string; desde?: string }>();
  return <PantallaFicha id={id} desde={desde === "mias" || desde === "privadas" ? desde : "liga"} />;
}
