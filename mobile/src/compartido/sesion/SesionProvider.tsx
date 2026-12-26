import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import type { Sesiones } from "@/compartido/plataforma/puertos";
import { debeLimpiarPorCambio, type IdUsuarioConocido } from "./cambioSesion";

export type EstadoSesion =
  | { estado: "cargando" }
  | { estado: "fuera" }
  | { estado: "dentro"; sesion: Session };

const SesionContexto = createContext<EstadoSesion>({ estado: "cargando" });
const PuertoContexto = createContext<Sesiones | null>(null);

/** Estado de la sesión. El adaptador concreto llega por props desde la raíz de la app. */
export function ProveedorSesion({
  sesiones,
  children,
  alCambiarDeUsuario,
}: {
  sesiones: Sesiones;
  children: ReactNode;
  alCambiarDeUsuario?: () => void | Promise<void>;
}) {
  const [estado, setEstado] = useState<EstadoSesion>({ estado: "cargando" });
  const idRef = useRef<IdUsuarioConocido>(undefined);
  const alCambiarRef = useRef(alCambiarDeUsuario);
  useEffect(() => {
    alCambiarRef.current = alCambiarDeUsuario;
  }, [alCambiarDeUsuario]);

  // cerrar() no resuelve hasta que la limpieza central ha corrido: se espera al adaptador
  // y después se limpia aquí (si el evento ya lo hizo, idRef ya es null y no se repite;
  // si el adaptador rechaza, no se limpia nada y el error sube a la pantalla).
  const puerto = useMemo<Sesiones>(() => ({
    ...sesiones,
    cerrar: async () => {
      const habiaUsuario = idRef.current;
      await sesiones.cerrar();
      if (typeof habiaUsuario === "string") {
        await alCambiarRef.current?.();
        if (idRef.current === habiaUsuario) {
          idRef.current = null;
          setEstado({ estado: "fuera" });
        }
      }
    },
  }), [sesiones]);

  useEffect(() => {
    let vigente = true;
    idRef.current = undefined;
    const aplicar = (sesion: Session | null) => {
      const siguiente = sesion?.user.id ?? null;
      if (debeLimpiarPorCambio(idRef.current, siguiente)) alCambiarRef.current?.();
      idRef.current = siguiente;
      setEstado(sesion ? { estado: "dentro", sesion } : { estado: "fuera" });
    };
    sesiones
      .obtener()
      .then((sesion) => {
        if (!vigente) return;
        idRef.current = sesion?.user.id ?? null;
        setEstado(sesion ? { estado: "dentro", sesion } : { estado: "fuera" });
      })
      // Si la lectura falla, mejor entrar sin sesion que quedarse cargando para siempre.
      .catch(() => {
        if (vigente) setEstado({ estado: "fuera" });
      });
    const parar = sesiones.escuchar(aplicar);
    return () => {
      vigente = false;
      parar();
    };
  }, [sesiones]);

  return (
    <PuertoContexto.Provider value={puerto}>
      <SesionContexto.Provider value={estado}>{children}</SesionContexto.Provider>
    </PuertoContexto.Provider>
  );
}

export function useSesion(): EstadoSesion {
  return useContext(SesionContexto);
}

/** El puerto de sesión, para entrar, salir o registrar desde las pantallas. */
export function useSesiones(): Sesiones {
  const puerto = useContext(PuertoContexto);
  if (!puerto) throw new Error("useSesiones fuera de ProveedorSesion");
  return puerto;
}
