import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { Almacen } from "@/compartido/plataforma/puertos";

const PrefContexto = createContext<Almacen | null>(null);

/** Preferencias de pantalla (segmento de la liga, orden del ranking). No son personales: se guardan en el dispositivo. */
export function ProveedorPreferencias({ almacen, children }: { almacen: Almacen; children: ReactNode }) {
  return <PrefContexto.Provider value={almacen}>{children}</PrefContexto.Provider>;
}

export function usePreferencia<T extends string>(clave: string, defecto: T, valido: readonly T[]): [T, (valor: T) => void] {
  const almacen = useContext(PrefContexto);
  const [valor, setValor] = useState<T>(() => {
    const guardado = almacen?.leer(`prefs.${clave}`) ?? null;
    return guardado && (valido as readonly string[]).includes(guardado) ? (guardado as T) : defecto;
  });
  const guardar = useCallback((nuevo: T) => {
    setValor(nuevo);
    almacen?.escribir(`prefs.${clave}`, nuevo);
  }, [almacen, clave]);
  return [valor, guardar];
}
