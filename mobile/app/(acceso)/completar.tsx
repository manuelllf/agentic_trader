import { PantallaCompletar } from "@/funciones/acceso";
import { useYo } from "@/compartido/liga/datos";
import { useSesion } from "@/compartido/sesion/SesionProvider";

export default function Completar() {
  const sesion = useSesion();
  const yo = useYo(sesion.estado === "dentro");
  if (!yo.data) return null;
  return <PantallaCompletar pedirEdad={!yo.data.edad_declarada} pedirTerminos />;
}
