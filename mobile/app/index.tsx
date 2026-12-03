import { PantallaArranque } from "@/funciones/arranque";
import { entorno } from "@/infra/entorno";

export default function Arranque() {
  return <PantallaArranque apiUrl={entorno.apiUrl} versionInstalada={entorno.versionApp} />;
}
