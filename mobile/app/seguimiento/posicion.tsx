import { Redirect, useLocalSearchParams } from "expo-router";
import { PantallaPosicionSeguimiento, SEGUIMIENTO_VISIBLE } from "@/funciones/mias";

export default function PosicionSeguimiento() {
  const { carteraId, ticker } = useLocalSearchParams<{ carteraId: string; ticker: string }>();
  // Sin Seguimiento en Android: ver SEGUIMIENTO_VISIBLE en mias/modelo/plataformaSeguimiento.
  if (!SEGUIMIENTO_VISIBLE) return <Redirect href={{ pathname: "/(pestanas)/mias" }} />;
  return <PantallaPosicionSeguimiento carteraId={carteraId} ticker={ticker} />;
}
