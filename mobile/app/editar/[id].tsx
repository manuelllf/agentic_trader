import { useLocalSearchParams } from "expo-router";
import { PantallaEditar } from "@/funciones/crear";

export default function Editar() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PantallaEditar id={id} />;
}
