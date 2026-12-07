import { useLocalSearchParams } from "expo-router";
import { PantallaLigaPrivada } from "@/funciones/privadas";

export default function LigaPrivada() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PantallaLigaPrivada id={id} />;
}
