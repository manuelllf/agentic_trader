import { useLocalSearchParams } from "expo-router";
import { PantallaEmpresa } from "@/funciones/ficha";

export default function Empresa() {
  const { id, ticker } = useLocalSearchParams<{ id: string; ticker: string }>();
  return <PantallaEmpresa id={id} ticker={ticker} />;
}
