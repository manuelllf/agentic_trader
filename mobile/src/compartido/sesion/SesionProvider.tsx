import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import type { Sesiones } from "@/compartido/plataforma/puertos";

export type EstadoSesion =
  | { estado: "cargando" }
  | { estado: "fuera" }
  | { estado: "dentro"; sesion: Session };

const SesionContexto = createContext<EstadoSesion>({ estado: "cargando" });

/** Estado de la sesión. El adaptador concreto llega por props desde la raíz de la app. */
export function ProveedorSesion({ sesiones, children }: { sesiones: Sesiones; children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoSesion>({ estado: "cargando" });

  useEffect(() => {
    let vigente = true;
    sesiones.obtener().then((sesion) => {
      if (vigente) setEstado(sesion ? { estado: "dentro", sesion } : { estado: "fuera" });
    });
    const parar = sesiones.escuchar((sesion) => {
      setEstado(sesion ? { estado: "dentro", sesion } : { estado: "fuera" });
    });
    return () => {
      vigente = false;
      parar();
    };
  }, [sesiones]);

  return <SesionContexto.Provider value={estado}>{children}</SesionContexto.Provider>;
}

export function useSesion(): EstadoSesion {
  return useContext(SesionContexto);
}
