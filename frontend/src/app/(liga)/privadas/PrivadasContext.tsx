"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { LigaResumen, Yo } from "@/lib/liga/api";

export interface EstadoPrivadas {
  enMarco: boolean;
  estado: "cargando" | "dentro" | "fuera";
  yo: Yo | null;
  puedeCrear: boolean;
  ligas: LigaResumen[] | string | undefined;
  cargando: boolean;
  fallo: boolean;
  recargar: () => void;
  abrirUnirse: () => void;
  abrirCrear: () => void;
  ligaActivaId: string | null;
  esEscritorio: boolean;
}

const PrivadasContext = createContext<EstadoPrivadas | null>(null);

export function PrivadasProvider({ valor, children }: { valor: EstadoPrivadas; children: ReactNode }) {
  return <PrivadasContext.Provider value={valor}>{children}</PrivadasContext.Provider>;
}

export function usePrivadas(): EstadoPrivadas | null {
  return useContext(PrivadasContext);
}

export interface ContextoLigaId {
  id: string;
  resumen?: LigaResumen;
  enPaginador?: boolean;
  /** Solo la página activa pinta el halo teñido para evitar solapes en el paginador. */
  activa?: boolean;
}

const LigaIdContext = createContext<ContextoLigaId | null>(null);

export function LigaIdProvider({
  id,
  resumen,
  enPaginador,
  activa = true,
  children,
}: ContextoLigaId & { children: ReactNode }) {
  return <LigaIdContext.Provider value={{ id, resumen, enPaginador, activa }}>{children}</LigaIdContext.Provider>;
}

export function useLigaIdContexto(): ContextoLigaId | null {
  return useContext(LigaIdContext);
}
