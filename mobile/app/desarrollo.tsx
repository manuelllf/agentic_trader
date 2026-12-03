import { Redirect } from "expo-router";
import { Catalogo } from "@/compartido/ui/Catalogo";

// Solo en desarrollo: en producción la ruta redirige a la portada de la app.
export default function Desarrollo() {
  if (!__DEV__) return <Redirect href="/liga" />;
  return <Catalogo />;
}
