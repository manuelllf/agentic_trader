import { useLocalSearchParams } from "expo-router";
import { PantallaAviso } from "@/funciones/liga";

export default function Aviso() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PantallaAviso id={Number(id)} />;
}
