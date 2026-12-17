import { useLocalSearchParams } from "expo-router";
import { PantallaDetalleAsistente } from "@/funciones/cuenta";

export default function DetalleAsistente() {
  const { cliente } = useLocalSearchParams<{ cliente: string }>();
  return <PantallaDetalleAsistente cliente={cliente} />;
}
