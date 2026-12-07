import type { Catalogo, ContenidoBorrador, Estrategia, Receta, RecetaEntrada, ReglaElegida } from "@/lib/liga/api";
import { escudoAleatorio, type EscudoValor } from "../_ui/Escudo";
import { ajustarNEmpresas, escudoParaApi, pesosIniciales } from "./cartera";

/** Estado completo del estudio mientras se monta o edita una estrategia. */
export type EstadoEstudio = {
  etapa: number;
  nombre: string;
  escudo: EscudoValor;
  idea: string;
  reglas: ReglaElegida[];
  excluidas: string[];
  pesos: Record<string, number>;
  n_empresas: number;
  reparto: string;
  max_por_sector: number;
  visibilidad: "privada" | "publicada";
  declara: "si" | "no" | null;
  cadaDia1: "revisar" | "mantener";
};

/** Estado inicial opcional al entrar en el estudio desde una propuesta, un estilo o de cero. */
export type EntradaEstudio = {
  idea?: string;
  reglas?: ReglaElegida[];
  pesos?: Record<string, number>;
  n_empresas?: number;
  reparto?: string;
  max_por_sector?: number;
  nombres?: Record<string, string>;
  desdeCero?: boolean;
};

export type AccionCerrarEstudio = "descartar" | "guardar_lista" | "dejar_borrador";

export function estadoInicial(catalogo: Catalogo): EstadoEstudio {
  return {
    etapa: 0,
    nombre: "",
    escudo: escudoAleatorio(),
    idea: "",
    reglas: [],
    excluidas: [],
    pesos: pesosIniciales(catalogo),
    n_empresas: catalogo.n_empresas.includes(5) ? 5 : (catalogo.n_empresas[0] ?? 5),
    reparto: catalogo.repartos[0] ?? "igual",
    max_por_sector: 0,
    visibilidad: "privada",
    declara: null,
    cadaDia1: "revisar",
  };
}

export function contenidoDe(e: EstadoEstudio): ContenidoBorrador {
  return {
    nombre: e.nombre,
    idea: e.idea,
    etapa: e.etapa,
    escudo: escudoParaApi(e.escudo),
    receta: {
      idea: e.idea.trim() ? e.idea.trim() : null,
      reglas: e.reglas,
      excluidas: e.excluidas,
      pesos: e.pesos,
      n_empresas: e.n_empresas,
      reparto: e.reparto,
      max_por_sector: e.max_por_sector,
    },
    interpretacion: [],
    visibilidad: e.visibilidad,
    declara_posiciones: e.declara,
    cada_dia_1: e.cadaDia1,
  };
}

export function estadoDesde(catalogo: Catalogo, c: ContenidoBorrador): EstadoEstudio {
  const base = estadoInicial(catalogo);
  return {
    ...base,
    etapa: c.etapa ?? 0,
    nombre: c.nombre ?? "",
    escudo: {
      forma: c.escudo.forma,
      dibujo: c.escudo.dibujo,
      color1: c.escudo.color1,
      color2: c.escudo.color2 ?? c.escudo.color1,
      iniciales: c.escudo.iniciales ?? "",
    },
    idea: c.idea ?? "",
    reglas: c.receta.reglas ?? [],
    excluidas: c.receta.excluidas ?? [],
    pesos: { ...base.pesos, ...(c.receta.pesos ?? {}) },
    n_empresas: c.receta.n_empresas ?? base.n_empresas,
    reparto: c.receta.reparto ?? base.reparto,
    max_por_sector: c.receta.max_por_sector ?? 0,
    visibilidad: c.visibilidad ?? "privada",
    declara: c.declara_posiciones ?? null,
    cadaDia1: c.cada_dia_1 ?? "revisar",
  };
}

export function estadoDeEdicion(
  catalogo: Catalogo,
  e: Pick<Estrategia, "nombre" | "escudo" | "visibilidad" | "declara_posiciones" | "cada_dia_1">,
  receta: Receta | null,
): EstadoEstudio {
  const base = estadoInicial(catalogo);
  return {
    ...base,
    nombre: e.nombre,
    escudo: {
      forma: e.escudo.forma,
      dibujo: e.escudo.dibujo,
      color1: e.escudo.color1,
      color2: e.escudo.color2 ?? e.escudo.color1,
      iniciales: e.escudo.iniciales ?? "",
    },
    idea: receta?.idea ?? "",
    reglas: receta?.reglas ?? [],
    excluidas: receta?.excluidas ?? [],
    pesos: { ...base.pesos, ...(receta?.pesos ?? {}) },
    n_empresas: receta?.n_empresas ?? base.n_empresas,
    reparto: receta?.reparto ?? base.reparto,
    max_por_sector: receta?.max_por_sector ?? 0,
    visibilidad: e.visibilidad === "publicada" ? "publicada" : "privada",
    declara: e.declara_posiciones === "si" || e.declara_posiciones === "no" ? e.declara_posiciones : null,
    cadaDia1: e.cada_dia_1 === "mantener" ? "mantener" : "revisar",
  };
}

export function estadoDePartida(opciones: {
  catalogo: Catalogo;
  inicial: { revision: number; contenido: ContenidoBorrador } | null;
  entrada?: EntradaEstudio | null;
  edicion?: { id: string; estado: EstadoEstudio };
}): EstadoEstudio {
  const { catalogo, inicial, entrada, edicion } = opciones;
  if (edicion) return edicion.estado;
  if (entrada) {
    const base = estadoInicial(catalogo);
    const reglas = entrada.reglas ?? [];
    const nBase = entrada.n_empresas ?? base.n_empresas;
    return {
      ...base,
      idea: entrada.idea ?? "",
      reglas,
      pesos: entrada.pesos ? { ...base.pesos, ...entrada.pesos } : base.pesos,
      n_empresas: ajustarNEmpresas(nBase, reglas, catalogo.reglas),
      reparto: entrada.reparto ?? base.reparto,
      max_por_sector: entrada.max_por_sector ?? base.max_por_sector,
    };
  }
  return inicial ? estadoDesde(catalogo, inicial.contenido) : estadoInicial(catalogo);
}

/** Receta enviada a vista previa y al guardado; omite listas vacías que el servidor rechazaría. */
export function recetaDe(e: EstadoEstudio): RecetaEntrada {
  return {
    reglas: e.reglas.filter((r) => !Object.values(r.params).some((v) => Array.isArray(v) && v.length === 0)),
    excluidas: e.excluidas,
    pesos: e.pesos,
    n_empresas: e.n_empresas,
    reparto: e.reparto,
    max_por_sector: e.max_por_sector,
    idea: e.idea.trim() ? e.idea.trim() : null,
  };
}

/** Decide qué ocurre al salir del estudio: con reglas nuevas se guarda como lista; sin ellas queda el borrador. */
export function accionAlCerrarEstudio(entrada: { editando: boolean; numReglas: number }): AccionCerrarEstudio {
  if (entrada.editando) return "descartar";
  return entrada.numReglas > 0 ? "guardar_lista" : "dejar_borrador";
}
