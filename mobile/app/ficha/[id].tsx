import { useLocalSearchParams } from "expo-router";
import { PantallaFicha } from "@/funciones/ficha";

export default function Ficha() {
  const { id, desde, compartir } = useLocalSearchParams<{ id: string; desde?: string; compartir?: string }>();
  return <PantallaFicha id={id} desde={desde === "mias" || desde === "privadas" ? desde : "liga"} compartirAlAbrir={compartir === "1"} />;
}
