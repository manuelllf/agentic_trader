import { useLocalSearchParams } from "expo-router";
import { PantallaPrivadas } from "@/funciones/privadas";

export default function Privadas() {
  const { ligaId } = useLocalSearchParams<{ ligaId?: string }>();
  return <PantallaPrivadas ligaInicialId={ligaId} />;
}
