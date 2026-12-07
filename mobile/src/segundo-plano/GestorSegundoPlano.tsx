import { useEffect } from "react";
import { AppState } from "react-native";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { refrescarWidgetsAhora, registrarTareaWidgets } from "./tarea";

/** Al abrir la app, al volver a ella y al cambiar la sesión: los widgets se ponen al día. */
export function GestorSegundoPlano() {
  const estado = useSesion().estado;

  useEffect(() => {
    void registrarTareaWidgets().catch(() => undefined);
  }, []);

  useEffect(() => {
    void refrescarWidgetsAhora().catch(() => undefined);
    const suscripcion = AppState.addEventListener("change", (siguiente) => {
      if (siguiente === "active") void refrescarWidgetsAhora().catch(() => undefined);
    });
    return () => suscripcion.remove();
  }, [estado]);

  return null;
}
