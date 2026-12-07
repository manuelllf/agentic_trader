import type { Catalogo, PropuestaItem, PropuestaNormalizada } from "./tipos";

export type SegmentoMarcado = { texto: string; marcado: boolean };

export type PasoComprobacion = {
  tipo: "leyendo" | "empresas" | "reglas" | "repasando" | "contando";
  items: string[];
};

/** Normaliza texto sin tildes y en minúsculas, guardando el índice de cada carácter en el original. */
function normalizarConMapa(texto: string): { norm: string; mapa: number[] } {
  let norm = "";
  const mapa: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    const base = texto[i]!.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    for (let j = 0; j < base.length; j++) {
      norm += base[j];
      mapa.push(i);
    }
  }
  return { norm, mapa };
}

/** Parte la frase en trozos marcados y sin marcar, tolerando solapes, mayúsculas y tildes. */
export function marcarFragmentos(
  frase: string,
  fragmentos: readonly (string | null | undefined)[],
): SegmentoMarcado[] {
  if (!frase) return [];
  const { norm, mapa } = normalizarConMapa(frase);
  const rangos: [number, number][] = [];

  for (const raw of fragmentos) {
    const limpio = raw?.trim();
    if (!limpio) continue;
    const { norm: aguja } = normalizarConMapa(limpio);
    if (!aguja) continue;

    // Busca primero coincidencia exacta y, si no aparece, sin tildes ni mayúsculas.
    const posExacta = frase.indexOf(limpio);
    if (posExacta >= 0) {
      rangos.push([posExacta, posExacta + limpio.length]);
      continue;
    }
    const posNorm = norm.indexOf(aguja);
    if (posNorm >= 0) {
      const inicio = mapa[posNorm]!;
      const fin = (mapa[posNorm + aguja.length - 1] ?? inicio) + 1;
      rangos.push([inicio, fin]);
    }
  }

  if (rangos.length === 0) return [{ texto: frase, marcado: false }];

  rangos.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const fusionados: [number, number][] = [];
  for (const [ini, fin] of rangos) {
    const ultimo = fusionados[fusionados.length - 1];
    if (!ultimo || ini > ultimo[1]) {
      fusionados.push([ini, fin]);
    } else if (fin > ultimo[1]) {
      ultimo[1] = fin;
    }
  }

  const salida: SegmentoMarcado[] = [];
  let cursor = 0;
  for (const [ini, fin] of fusionados) {
    if (ini > cursor) salida.push({ texto: frase.slice(cursor, ini), marcado: false });
    salida.push({ texto: frase.slice(ini, fin), marcado: true });
    cursor = fin;
  }
  if (cursor < frase.length) salida.push({ texto: frase.slice(cursor), marcado: false });
  return salida;
}

/** Plan de pasos que se recorren al llegar la propuesta del servidor. */
export function planDePasos(
  items: readonly PropuestaItem[],
  catalogo: Catalogo,
  nombres: Record<string, string> = {},
): PasoComprobacion[] {
  const empresas: string[] = [];
  const reglas: string[] = [];

  for (const item of items) {
    const def = catalogo.reglas.find((r) => r.clave === item.clave);
    const lista = Array.isArray(item.params.empresas) ? item.params.empresas.map(String) : null;
    if (lista && lista.length > 0) {
      for (const ticker of lista) {
        const nombre = nombres[ticker] ?? def?.empresas?.find((e) => e.ticker === ticker)?.nombre ?? ticker;
        if (!empresas.includes(nombre)) empresas.push(nombre);
      }
    } else if (def) {
      if (!reglas.includes(def.titulo)) reglas.push(def.titulo);
    }
  }

  const pasos: PasoComprobacion[] = [{ tipo: "leyendo", items: [] }];
  if (empresas.length > 0) pasos.push({ tipo: "empresas", items: empresas });
  if (reglas.length > 0) pasos.push({ tipo: "reglas", items: reglas });
  pasos.push({ tipo: "repasando", items: [] });
  pasos.push({ tipo: "contando", items: [] });
  return pasos;
}

/** Forma bruta de POST /liga/convertir (nuevo ampliado o clásico). */
type RespuestaBruta = {
  propuesta?: { clave: string; params?: Record<string, unknown>; fragmento?: string | null; detalle?: string }[];
  sin_aplicar?: string[];
  cumplen?: number | null;
  nombres?: Record<string, string>;
  reglas?: { clave: string; params?: Record<string, unknown> }[];
  interpretacion?: { intencion: string; tipo: string; motivo: string }[];
  quedan?: number;
};

/** Adapta la respuesta del conversor (ampliado o clásico) a una estructura única. */
export function normalizarRespuestaConvertir(raw: unknown, catalogo: Catalogo): PropuestaNormalizada {
  const r = (raw ?? {}) as RespuestaBruta;
  const clavesValidas = new Set(catalogo.reglas.map((c) => c.clave));
  const quedan = typeof r.quedan === "number" ? r.quedan : 0;

  if (Array.isArray(r.propuesta)) {
    const items: PropuestaItem[] = r.propuesta
      .filter((p) => clavesValidas.has(p.clave))
      .map((p) => ({
        clave: p.clave,
        params: p.params ?? {},
        fragmento: p.fragmento ?? null,
        detalle: p.detalle ?? "",
        activa: true,
      }));
    return {
      items,
      sinAplicar: Array.isArray(r.sin_aplicar) ? r.sin_aplicar.filter(Boolean) : [],
      cumplen: typeof r.cumplen === "number" ? r.cumplen : null,
      nombres: r.nombres ?? {},
      quedan,
    };
  }

  const interp = Array.isArray(r.interpretacion) ? r.interpretacion : [];
  const items: PropuestaItem[] = (Array.isArray(r.reglas) ? r.reglas : [])
    .filter((x) => clavesValidas.has(x.clave))
    .map((x, idx) => ({
      clave: x.clave,
      params: x.params ?? {},
      fragmento: interp[idx]?.intencion ?? null,
      detalle: interp[idx]?.motivo ?? "",
      activa: true,
    }));
  const sinAplicar = interp
    .filter((i) => i.tipo === "no_disponible")
    .map((i) => i.intencion)
    .filter(Boolean);

  return { items, sinAplicar, cumplen: null, nombres: {}, quedan };
}
