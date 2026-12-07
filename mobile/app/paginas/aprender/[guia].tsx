import { useLocalSearchParams } from "expo-router";
import { PantallaGuia } from "@/funciones/paginas";

export default function Guia() {
  const { guia } = useLocalSearchParams<{ guia: string }>();
  return <PantallaGuia slug={guia} />;
}
