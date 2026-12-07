import type { EscudoValor } from "@/compartido/ui/escudoDatos";
import { escudoAleatorio, escudoDeApi } from "@/compartido/ui/escudoDatos";
import { pesosIniciales, escudoParaApi } from "./receta";
import type { Catalogo, ContenidoBorrador, ReglaElegida, Receta } from "./tipos";

/** Todo lo que el usuario va montando en Crear. Se guarda como borrador en el servidor. */
export type Estado = {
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

/** El estado de un editor nuevo: lo que la web pone al empezar. */
export function estadoInicial(catalogo: Catalogo): Estado {
  return {
    etapa: 0,
    nombre: "",
    escudo: escudoAleatorio(),
    idea: "",
    reglas: [],
    excluidas: [],
    pesos: pesosIniciales(catalogo),
    n_empresas: catalogo.n_empresas.includes(5) ? 5 : (catalogo.n_empresas[0] ?? 5),
    reparto: catalogo.repartos[0] ?? "",
    max_por_sector: 0,
    visibilidad: "privada",
    declara: null,
    cadaDia1: "revisar",
  };
}

/** Lo que se guarda del borrador: mismo formato que la web (ContenidoBorrador). */
export function contenidoDe(e: Estado): ContenidoBorrador {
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

/** Reconstruye el estado desde un borrador guardado, con los valores de la web como respaldo. */
export function estadoDesde(catalogo: Catalogo, c: ContenidoBorrador): Estado {
  const base = estadoInicial(catalogo);
  return {
    ...base,
    etapa: c.etapa ?? 0,
    nombre: c.nombre ?? "",
    escudo: { forma: c.escudo.forma, dibujo: c.escudo.dibujo, color1: c.escudo.color1, color2: c.escudo.color2, iniciales: c.escudo.iniciales ?? "" },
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

/** Lo que de una estrategia ya creada entra en el editor al editarla (la API de estrategias). */
export type DatosEdicion = {
  nombre: string;
  escudo: { forma: string; dibujo: string; color1: string; color2?: string | null; iniciales?: string | null };
  visibilidad: string;
  declara_posiciones?: string | null;
  cada_dia_1?: string | null;
};

/** El estado de «Editar»: la receta y los datos de la estrategia, como los deja la web al abrirla. */
export function estadoDeEdicion(catalogo: Catalogo, e: DatosEdicion, receta: Receta | null): Estado {
  const base = estadoInicial(catalogo);
  return {
    ...base,
    nombre: e.nombre,
    escudo: escudoDeApi(e.escudo),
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

/** La receta que se pide a la API para ver la cartera (y que se guarda al apuntarse). */
export function recetaDe(e: Estado): Receta {
  return {
    // Una regla de sectores o empresas sin nada elegido todavía no cuenta: el servidor la rechazaría.
    reglas: e.reglas.filter((r) => !Object.values(r.params).some((v) => Array.isArray(v) && v.length === 0)),
    excluidas: e.excluidas,
    pesos: e.pesos,
    n_empresas: e.n_empresas,
    reparto: e.reparto,
    max_por_sector: e.max_por_sector,
    idea: e.idea.trim() ? e.idea.trim() : null,
  };
}
