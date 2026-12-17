import { useEffect } from "react";
import { useRouter } from "expo-router";
import { PantallaCompletar } from "@/funciones/acceso";
import { useYo } from "@/compartido/liga/datos";
import { useSesion } from "@/compartido/sesion/SesionProvider";

export default function Completar() {
  const router = useRouter();
  const sesion = useSesion();
  const yo = useYo(sesion.estado === "dentro");
  // Como la web: si la cuenta ya no está pendiente, no se muestra el paso y se entra a la liga.
  const alDia = yo.data !== undefined && yo.data.pendiente !== true;
  useEffect(() => {
    if (alDia) router.replace("/liga");
  }, [alDia, router]);
  if (!yo.data || alDia) return null;
  return <PantallaCompletar pedirEdad={!yo.data.edad_declarada} pedirTerminos />;
}
