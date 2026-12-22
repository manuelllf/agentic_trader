import { Redirect, useLocalSearchParams } from "expo-router";
import { PantallaCarteraSeguimiento, SEGUIMIENTO_VISIBLE } from "@/funciones/mias";

export default function CarteraSeguimiento() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Sin Seguimiento en Android: ver SEGUIMIENTO_VISIBLE en mias/modelo/plataformaSeguimiento.
  if (!SEGUIMIENTO_VISIBLE) return <Redirect href={{ pathname: "/(pestanas)/mias" }} />;
  return <PantallaCarteraSeguimiento id={id} />;
}
