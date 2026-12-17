import { useLocalSearchParams } from "expo-router";
import { PantallaGuiaAsistente } from "@/funciones/cuenta";

export default function GuiaAsistente() {
  const { proveedor } = useLocalSearchParams<{ proveedor: string }>();
  return <PantallaGuiaAsistente proveedor={proveedor} />;
}
