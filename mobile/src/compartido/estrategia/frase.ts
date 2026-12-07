import { signo } from "@vennett/liga-dominio";

/** La estrategia contada como texto: cada regla del catálogo trae su frase y aquí se rellena y se une. */
export type IdiomaFrase = "es" | "en";
export type EmpresaCatalogo = { ticker: string; nombre: string; disponible: boolean };

/** Lo que el catálogo ampliado (`GET /liga/catalogo?ampliado=true`) añade a cada regla. */
export type ReglaConFrase = {
  clave: string;
  titulo: string;
  /** Plantilla: `{v}` es el valor; las de tamaño, sectores y empresas la componen con su lista. */
  frase?: string;
  /** Las listas con nombre traen otra para cuando se les quita alguna empresa (`{v}`: «sin Tesla»). */
  frase_parcial?: string;
  ayuda?: string;
  forma?: "numero" | "fija" | "tamano" | "sectores" | "empresas" | "lista";
  unidad?: string;
  tope?: boolean;
  suma?: boolean;
  empresas?: EmpresaCatalogo[];
  parametros: { nombre: string; defecto?: unknown }[];
};

export type ReglaDeReceta = { clave: string; params: Record<string, unknown> };

const SIN_TOPE = 5_000_000;
const DURO = " ";

/** «a, b y c» con la «e» ante sonido i; en inglés, «a, b and c». */
export function enLista(partes: readonly string[], idioma: IdiomaFrase, disyuntiva = false): string {
  if (partes.length < 2) return partes.join("");
  const ultima = partes[partes.length - 1] ?? "";
  const sonidoI = /^(i|hi(?!e))/i.test(ultima);
  const sonidoO = /^(o|ho)/i.test(ultima);
  const nexo = idioma === "en" ? (disyuntiva ? "or" : "and") : disyuntiva ? (sonidoO ? "u" : "o") : sonidoI ? "e" : "y";
  return `${partes.slice(0, -1).join(", ")} ${nexo} ${ultima}`;
}

export function numeroSimple(valor: number, idioma: IdiomaFrase): string {
  const decimales = Number.isInteger(valor) ? 0 : Number.isInteger(Math.round(valor * 1000) / 100) ? 1 : 2;
  return signo(valor, decimales, idioma).replace(/^\+/, "");
}

/** Millones de dólares: «300 M$», «1,5 B$» en español; «$300M», «$1.5T» en inglés. */
export function dineroMillones(millones: number, idioma: IdiomaFrase): string {
  const grande = millones >= 1_000_000;
  const n = numeroSimple(grande ? millones / 1_000_000 : millones, idioma);
  if (idioma === "en") return `$${n}${grande ? "T" : "M"}`;
  return `${n}${DURO}${grande ? "B$" : "M$"}`;
}

const textos = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** La frase de una regla con sus valores: «que no pasen de PER 18», «de las 7 magníficas, sin Tesla». */
export function fraseRegla(
  def: ReglaConFrase,
  regla: ReglaDeReceta,
  sectores: Record<string, string>,
  nombres: Record<string, string>,
  idioma: IdiomaFrase,
): string {
  const plantilla = def.frase ?? def.titulo.toLowerCase();
  const valor = (nombre: string) => regla.params[nombre] ?? def.parametros.find((p) => p.nombre === nombre)?.defecto;
  const poner = (texto: string, t = plantilla) => t.replace("{v}", texto);
  const nombre = (t: string) => def.empresas?.find((e) => e.ticker === t)?.nombre ?? nombres[t] ?? t;

  if (def.forma === "tamano") {
    const desde = Number(valor("desde"));
    const hasta = Number(valor("hasta"));
    if (hasta >= SIN_TOPE) return idioma === "en" ? `worth more than ${dineroMillones(desde, idioma)}` : `de más de ${dineroMillones(desde, idioma)}`;
    return idioma === "en"
      ? `worth ${dineroMillones(desde, idioma)} to ${dineroMillones(hasta, idioma)}`
      : `de ${dineroMillones(desde, idioma)} a ${dineroMillones(hasta, idioma)} en bolsa`;
  }
  if (def.forma === "sectores") {
    return poner(enLista(textos(valor("sectores")).map((s) => (sectores[s] ?? s).toLowerCase()), idioma));
  }
  if (def.forma === "empresas") {
    return poner(enLista(textos(valor("empresas")).map(nombre), idioma, def.suma === true));
  }
  if (def.forma === "lista") {
    const todas = (def.empresas ?? []).map((e) => e.ticker);
    const puestas = textos(valor("empresas"));
    const fuera = todas.filter((t) => !puestas.includes(t));
    if (fuera.length === 0 || puestas.length === 0) return plantilla;
    const quita = puestas.length * 2 > todas.length;
    const lista = enLista((quita ? fuera : puestas).map(nombre), idioma);
    const resto = idioma === "en" ? `${quita ? "without" : "only"} ${lista}` : `${quita ? "sin" : "solo"} ${lista}`;
    return poner(resto, def.frase_parcial ?? `${plantilla}, {v}`);
  }
  const primero = def.parametros[0];
  if (!primero) return plantilla;
  const n = Number(valor(primero.nombre));
  return poner(Number.isFinite(n) ? numeroSimple(n, idioma) : "").replace(/(\d) (%|M\$|\$)/g, `$1${DURO}$2`);
}

const PRIORIDADES: Record<string, readonly number[]> = {
  equilibrado: [1, 1, 1, 1],
  negocio: [2, 1, 1, 1],
  precio: [1, 2, 1, 1],
  solidez: [1, 1, 2, 1],
};

/** A qué prioridad corresponden unos pesos (en proporción), o null si están hechos a medida. */
export function prioridadDe(pesos: Record<string, number>): "equilibrado" | "negocio" | "precio" | "solidez" | null {
  const p = ["negocio", "precio", "deuda", "pronto"].map((k) => pesos[k] ?? 0);
  const total = p.reduce((a, b) => a + b, 0);
  if (!total) return null;
  for (const [clave, forma] of Object.entries(PRIORIDADES)) {
    const base = forma.reduce((a, b) => a + b, 0);
    if (p.every((v, i) => Math.abs(v / total - (forma[i] ?? 0) / base) < 0.001)) return clave as "negocio";
  }
  return null;
}

/** Cuántas empresas como mucho caben si todas las reglas que suman son listas cerradas; null si no lo son. */
export function tamanoDeListas(reglas: readonly ReglaDeReceta[], catalogo: readonly ReglaConFrase[]): number | null {
  const suman = reglas.filter((r) => catalogo.find((d) => d.clave === r.clave)?.suma);
  if (suman.length === 0 || suman.some((r) => !Array.isArray(r.params.empresas))) return null;
  return Math.min(10, new Set(suman.flatMap((r) => textos(r.params.empresas))).size) || null;
}
