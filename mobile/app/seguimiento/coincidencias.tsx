import { Redirect, useLocalSearchParams } from "expo-router";
import { PantallaCoincidenciasSeguimiento, SEGUIMIENTO_VISIBLE } from "@/funciones/mias";

export default function CoincidenciasSeguimiento() {
  const { carteraId } = useLocalSearchParams<{ carteraId: string }>();
  // Sin Seguimiento en Android: ver SEGUIMIENTO_VISIBLE en mias/modelo/plataformaSeguimiento.
  if (!SEGUIMIENTO_VISIBLE) return <Redirect href={{ pathname: "/(pestanas)/mias" }} />;
  return <PantallaCoincidenciasSeguimiento carteraId={carteraId} />;
}
