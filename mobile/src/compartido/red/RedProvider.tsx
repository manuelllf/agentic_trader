import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { focusManager, onlineManager } from "@tanstack/react-query";
import { AppState, type AppStateStatus } from "react-native";
import type { Red } from "@/compartido/plataforma/puertos";

const RedContexto = createContext<boolean>(true);

/** Conecta el estado de red con TanStack Query (reintenta al volver) y expone si hay conexión. */
export function ProveedorRed({ red, children }: { red: Red; children: ReactNode }) {
  const [enLinea, setEnLinea] = useState(true);

  useEffect(() => {
    red.enLinea().then((estado) => {
      setEnLinea(estado);
      onlineManager.setOnline(estado);
    });
    const parar = red.suscribir((estado) => {
      setEnLinea(estado);
      onlineManager.setOnline(estado);
    });
    const alCambiarEstado = (estado: AppStateStatus) => focusManager.setFocused(estado === "active");
    const suscripcionApp = AppState.addEventListener("change", alCambiarEstado);
    return () => {
      parar();
      suscripcionApp.remove();
    };
  }, [red]);

  return <RedContexto.Provider value={enLinea}>{children}</RedContexto.Provider>;
}

export function useEnLinea(): boolean {
  return useContext(RedContexto);
}
