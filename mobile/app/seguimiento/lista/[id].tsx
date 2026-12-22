import { Redirect, useLocalSearchParams } from "expo-router";
import { PantallaListaSeguimiento, SEGUIMIENTO_VISIBLE } from "@/funciones/mias";

export default function ListaSeguimientoDetalle() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Sin Seguimiento en Android: ver SEGUIMIENTO_VISIBLE en mias/modelo/plataformaSeguimiento.
  if (!SEGUIMIENTO_VISIBLE) return <Redirect href={{ pathname: "/(pestanas)/mias" }} />;
  return <PantallaListaSeguimiento id={id} />;
}
