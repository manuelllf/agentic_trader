import { useLocalSearchParams } from "expo-router";
import { PantallaLegalDoc, type DocumentoLegal } from "@/funciones/paginas";
import { PantallaVacia } from "@/compartido/ui/PantallaVacia";

const DOCUMENTOS: DocumentoLegal[] = ["aviso", "privacidad", "terminos", "cookies"];

export default function Documento() {
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const documento = DOCUMENTOS.find((d) => d === doc);
  if (!documento) return <PantallaVacia nombre="paginas/legal" />;
  return <PantallaLegalDoc doc={documento} />;
}
