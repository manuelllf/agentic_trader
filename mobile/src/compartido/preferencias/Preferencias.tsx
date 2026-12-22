import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Almacen } from "@/compartido/plataforma/puertos";

export type TiendaPreferencias = {
  leer<T extends string>(clave: string, defecto: T, valido: readonly T[]): T;
  guardar<T extends string>(clave: string, valor: T): void;
  suscribir(clave: string, oyente: () => void): () => void;
};

/** Tienda compartida: lo que guarda una pantalla lo ven al momento las demás con la misma clave. */
export function crearTiendaPreferencias(almacen: Almacen | null): TiendaPreferencias {
  const valores = new Map<string, string>();
  const oyentes = new Map<string, Set<() => void>>();
  return {
    leer(clave, defecto, valido) {
      const enMemoria = valores.get(clave);
      if (enMemoria !== undefined) return enMemoria as typeof defecto;
      const guardado = almacen?.leer(`prefs.${clave}`) ?? null;
      const valor = guardado && (valido as readonly string[]).includes(guardado) ? (guardado as typeof defecto) : defecto;
      valores.set(clave, valor);
      return valor;
    },
    guardar(clave, valor) {
      valores.set(clave, valor);
      almacen?.escribir(`prefs.${clave}`, valor);
      oyentes.get(clave)?.forEach((oyente) => oyente());
    },
    suscribir(clave, oyente) {
      let conjunto = oyentes.get(clave);
      if (!conjunto) {
        conjunto = new Set();
        oyentes.set(clave, conjunto);
      }
      conjunto.add(oyente);
      return () => {
        conjunto.delete(oyente);
      };
    },
  };
}

const PrefContexto = createContext<TiendaPreferencias | null>(null);

/** Preferencias de pantalla (segmento de la liga, orden del ranking). No son personales: se guardan en el dispositivo. */
export function ProveedorPreferencias({ almacen, children }: { almacen: Almacen; children: ReactNode }) {
  const tienda = useMemo(() => crearTiendaPreferencias(almacen), [almacen]);
  return <PrefContexto.Provider value={tienda}>{children}</PrefContexto.Provider>;
}

export function usePreferencia<T extends string>(clave: string, defecto: T, valido: readonly T[]): [T, (valor: T) => void] {
  const delContexto = useContext(PrefContexto);
  const [local] = useState(() => crearTiendaPreferencias(null));
  const tienda = delContexto ?? local;
  const suscribir = useCallback((oyente: () => void) => tienda.suscribir(clave, oyente), [tienda, clave]);
  const obtener = useCallback(() => tienda.leer(clave, defecto, valido), [tienda, clave, defecto, valido]);
  const valor = useSyncExternalStore(suscribir, obtener, obtener);
  const guardar = useCallback((nuevo: T) => tienda.guardar(clave, nuevo), [tienda, clave]);
  return [valor, guardar];
}
