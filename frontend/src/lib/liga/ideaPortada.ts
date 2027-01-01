// La receta elegida en la portada viaja a Crear por localStorage: sobrevive al alta con Google
// o confirmación de correo en otra pestaña, caduca a las 24 h y se consume una sola vez.
import type { ReglaElegida } from "./api";

export const CLAVE_RECETA_PORTADA = "vennett.idea-portada";
export const VIGENCIA_RECETA_PORTADA_MS = 24 * 60 * 60 * 1000;

const MARGEN_RELOJ_MS = 60_000;
const MAX_IDEA = 300;
const MAX_ESTILO = 60;
const MAX_REGLAS = 50;
const CLAVE_REGLA_RE = /^[a-z0-9_]{1,64}$/;
const CLAVES_PESO = ["negocio", "precio", "deuda", "pronto", "pregunta"] as const;
const N_EMPRESAS_VALIDOS = new Set([3, 5, 7, 10]);
const REPARTOS_VALIDOS = new Set(["igual", "nota"]);
const MAX_POR_SECTOR = 10;

export type RecetaPortada = {
  idea: string;
  estilo?: string;
  reglas: ReglaElegida[];
  pesos: Record<string, number>;
  n_empresas: number;
  reparto: string;
  max_por_sector: number;
  resumen: { reglas: number; empresas: number };
};

type SobreReceta = {
  guardadaEn: number;
  receta: RecetaPortada;
};

function local(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function esParametroValido(v: unknown): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string") return v.length <= 200;
  if (typeof v === "boolean") return true;
  if (Array.isArray(v)) {
    return v.length <= 50 && v.every((item) => typeof item === "string" && item.length <= 100);
  }
  return false;
}

function normalizarRegla(raw: unknown): ReglaElegida | null {
  if (!esObjeto(raw)) return null;
  const { clave, params } = raw;
  if (typeof clave !== "string" || !CLAVE_REGLA_RE.test(clave)) return null;
  if (!esObjeto(params)) return null;
  const copia: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (!k || k.length > 64 || !esParametroValido(v)) return null;
    copia[k] = Array.isArray(v) ? [...v] : v;
  }
  return { clave, params: copia };
}

function validarPesos(raw: unknown): Record<string, number> | null {
  if (!esObjeto(raw)) return null;
  const claves = Object.keys(raw);
  if (claves.length !== CLAVES_PESO.length) return null;
  const pesos: Record<string, number> = {};
  for (const k of CLAVES_PESO) {
    const v = raw[k];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 50 || v % 5 !== 0) {
      return null;
    }
    pesos[k] = v;
  }
  return pesos;
}

export function parsearRecetaPortada(
  crudo: string | null,
  ahora: number = Date.now(),
  clavesValidas?: ReadonlySet<string>,
): RecetaPortada | null {
  if (!crudo) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(crudo);
  } catch {
    return null;
  }
  if (!esObjeto(parsed)) return null;
  const { guardadaEn, receta } = parsed;
  if (typeof guardadaEn !== "number" || !Number.isFinite(guardadaEn)) return null;
  if (ahora - guardadaEn > VIGENCIA_RECETA_PORTADA_MS || guardadaEn > ahora + MARGEN_RELOJ_MS) {
    return null;
  }
  if (!esObjeto(receta)) return null;

  if (typeof receta.idea !== "string") return null;
  const idea = receta.idea.trim();
  if (idea.length > MAX_IDEA) return null;

  let estilo: string | undefined;
  if (receta.estilo !== undefined) {
    if (typeof receta.estilo !== "string" || !receta.estilo.trim() || receta.estilo.length > MAX_ESTILO) {
      return null;
    }
    estilo = receta.estilo.trim();
  }

  if (!Array.isArray(receta.reglas) || receta.reglas.length > MAX_REGLAS) return null;
  const reglas: ReglaElegida[] = [];
  for (const r of receta.reglas) {
    const normalizada = normalizarRegla(r);
    if (!normalizada) return null;
    if (!clavesValidas || clavesValidas.has(normalizada.clave)) {
      reglas.push(normalizada);
    }
  }

  const pesos = validarPesos(receta.pesos);
  if (!pesos) return null;

  if (typeof receta.n_empresas !== "number" || !N_EMPRESAS_VALIDOS.has(receta.n_empresas)) return null;
  if (typeof receta.reparto !== "string" || !REPARTOS_VALIDOS.has(receta.reparto)) return null;
  if (
    typeof receta.max_por_sector !== "number"
    || !Number.isInteger(receta.max_por_sector)
    || receta.max_por_sector < 0
    || receta.max_por_sector > MAX_POR_SECTOR
  ) {
    return null;
  }

  if (!esObjeto(receta.resumen)) return null;
  const { reglas: numReglas, empresas: numEmpresas } = receta.resumen;
  if (
    typeof numReglas !== "number" || !Number.isInteger(numReglas) || numReglas < 0
    || typeof numEmpresas !== "number" || !Number.isInteger(numEmpresas) || numEmpresas < 0
  ) {
    return null;
  }

  return {
    idea,
    ...(estilo ? { estilo } : {}),
    reglas,
    pesos,
    n_empresas: receta.n_empresas,
    reparto: receta.reparto,
    max_por_sector: receta.max_por_sector,
    resumen: { reglas: numReglas, empresas: numEmpresas },
  };
}

export function leerRecetaPortadaCruda(almacen: Storage | null = local()): string | null {
  try {
    return almacen?.getItem(CLAVE_RECETA_PORTADA) ?? null;
  } catch {
    return null;
  }
}

export function suscribirRecetaPortada(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const alCambiar = (e: StorageEvent) => {
    if (e.key === null || e.key === CLAVE_RECETA_PORTADA) cb();
  };
  window.addEventListener("storage", alCambiar);
  return () => window.removeEventListener("storage", alCambiar);
}

export function guardarRecetaPortada(
  receta: RecetaPortada,
  almacen: Storage | null = local(),
  ahora: number = Date.now(),
): void {
  try {
    const sobre: SobreReceta = {
      guardadaEn: ahora,
      receta: {
        ...receta,
        idea: receta.idea.trim().slice(0, MAX_IDEA),
        ...(receta.estilo ? { estilo: receta.estilo.trim() } : {}),
      },
    };
    almacen?.setItem(CLAVE_RECETA_PORTADA, JSON.stringify(sobre));
  } catch {
    /* sin almacenamiento, Crear empieza vacío */
  }
}

export function verRecetaPortada(
  almacen: Storage | null = local(),
  ahora: number = Date.now(),
  clavesValidas?: ReadonlySet<string>,
): RecetaPortada | null {
  try {
    const crudo = almacen?.getItem(CLAVE_RECETA_PORTADA) ?? null;
    if (!crudo) return null;
    const receta = parsearRecetaPortada(crudo, ahora, clavesValidas);
    if (!receta) {
      almacen?.removeItem(CLAVE_RECETA_PORTADA);
      return null;
    }
    return receta;
  } catch {
    return null;
  }
}

export function tomarRecetaPortada(
  almacen: Storage | null = local(),
  ahora: number = Date.now(),
  clavesValidas?: ReadonlySet<string>,
): RecetaPortada | null {
  try {
    const crudo = almacen?.getItem(CLAVE_RECETA_PORTADA) ?? null;
    almacen?.removeItem(CLAVE_RECETA_PORTADA);
    return parsearRecetaPortada(crudo, ahora, clavesValidas);
  } catch {
    return null;
  }
}
