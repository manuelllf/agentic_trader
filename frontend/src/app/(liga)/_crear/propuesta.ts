import type { Catalogo, ConvertirResultado } from "@/lib/liga/api";

export type PropuestaItem = {
  clave: string;
  params: Record<string, unknown>;
  fragmento: string | null;
  detalle: string;
  activa: boolean;
};

export type PropuestaNormalizada = {
  items: PropuestaItem[];
  sinAplicar: string[];
  cumplen: number | null;
  nombres: Record<string, string>;
  quedan: number;
};

export type SegmentoMarcado = { texto: string; marcado: boolean };

export type PasoComprobacion = {
  tipo: "leyendo" | "empresas" | "reglas" | "repasando" | "contando";
  items: string[];
};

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

/** Parte la frase en trozos marcados y sin marcar tolerando solapes, mayúsculas y tildes. */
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
    if (!ultimo || ini > ultimo[1]) fusionados.push([ini, fin]);
    else if (fin > ultimo[1]) ultimo[1] = fin;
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

/** Construye los pasos visibles de comprobación a partir de la respuesta real del servidor. */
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
    } else if (def && !reglas.includes(def.titulo)) {
      reglas.push(def.titulo);
    }
  }

  const pasos: PasoComprobacion[] = [{ tipo: "leyendo", items: [] }];
  if (empresas.length > 0) pasos.push({ tipo: "empresas", items: empresas });
  if (reglas.length > 0) pasos.push({ tipo: "reglas", items: reglas });
  pasos.push({ tipo: "repasando", items: [] });
  pasos.push({ tipo: "contando", items: [] });
  return pasos;
}

/** Normaliza la respuesta de POST /liga/convertir (ampliado o clásico). */
export function normalizarRespuestaConvertir(raw: ConvertirResultado, catalogo: Catalogo): PropuestaNormalizada {
  const clavesValidas = new Set(catalogo.reglas.map((c) => c.clave));
  const quedan = typeof raw.quedan === "number" ? raw.quedan : 0;

  if (Array.isArray(raw.propuesta)) {
    const items: PropuestaItem[] = raw.propuesta
      .filter((p) => clavesValidas.has(p.clave))
      .map((p) => ({
        clave: p.clave,
        params: p.params ?? {},
        fragmento: p.fragmento ?? null,
        detalle: p.detalle ?? "",
        activa: true,
      }));
    // Lo que el catálogo cargado no reconoce no se pierde en silencio: pasa a «sin aplicar».
    const desconocidas = raw.propuesta
      .filter((p) => !clavesValidas.has(p.clave))
      .map((p) => p.fragmento || p.clave)
      .filter(Boolean);
    const sinAplicarServidor = Array.isArray(raw.sin_aplicar) ? raw.sin_aplicar.filter(Boolean) : [];
    return {
      items,
      sinAplicar: [...sinAplicarServidor, ...desconocidas],
      cumplen: typeof raw.cumplen === "number" ? raw.cumplen : null,
      nombres: raw.nombres ?? {},
      quedan,
    };
  }

  const interp = Array.isArray(raw.interpretacion) ? raw.interpretacion : [];
  const items: PropuestaItem[] = (Array.isArray(raw.reglas) ? raw.reglas : [])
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
