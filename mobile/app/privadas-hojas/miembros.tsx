import { useLocalSearchParams } from "expo-router";
import { HojaMiembros } from "@/funciones/privadas";

export default function Miembros() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HojaMiembros id={id} />;
}
