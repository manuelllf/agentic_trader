export type ClaveCalculadora = "interes" | "objetivo" | "fire" | "comisiones" | "rentabilidad" | "activos";

export interface Calculadora {
  slug: string;
  clave: ClaveCalculadora;
  ruta: string;
  claveNombre: string;
  claveMiga: string;
  claveTarjetaDesc: string;
  claveH1: string;
  claveMetaTitulo: string;
  claveMetaDescripcion: string;
}

export const CALCULADORAS: readonly Calculadora[] = [
  {
    slug: "interes-compuesto",
    clave: "interes",
    ruta: "/calculadoras/interes-compuesto",
    claveNombre: "calc_interes_nombre",
    claveMiga: "calc_interes_nombre",
    claveTarjetaDesc: "calc_interes_tarjeta_desc",
    claveH1: "calc_interes_h1",
    claveMetaTitulo: "calc_interes_meta_titulo",
    claveMetaDescripcion: "calc_interes_meta_descripcion",
  },
  {
    slug: "ahorro-mensual-objetivo",
    clave: "objetivo",
    ruta: "/calculadoras/ahorro-mensual-objetivo",
    claveNombre: "calc_objetivo_nombre",
    claveMiga: "calc_objetivo_nombre",
    claveTarjetaDesc: "calc_objetivo_tarjeta_desc",
    claveH1: "calc_objetivo_h1",
    claveMetaTitulo: "calc_objetivo_meta_titulo",
    claveMetaDescripcion: "calc_objetivo_meta_descripcion",
  },
  {
    slug: "fire",
    clave: "fire",
    ruta: "/calculadoras/fire",
    claveNombre: "calc_fire_nombre",
    claveMiga: "calc_fire_miga",
    claveTarjetaDesc: "calc_fire_tarjeta_desc",
    claveH1: "calc_fire_h1",
    claveMetaTitulo: "calc_fire_meta_titulo",
    claveMetaDescripcion: "calc_fire_meta_descripcion",
  },
  {
    slug: "comisiones-fondos",
    clave: "comisiones",
    ruta: "/calculadoras/comisiones-fondos",
    claveNombre: "calc_comisiones_nombre",
    claveMiga: "calc_comisiones_miga",
    claveTarjetaDesc: "calc_comisiones_tarjeta_desc",
    claveH1: "calc_comisiones_h1",
    claveMetaTitulo: "calc_comisiones_meta_titulo",
    claveMetaDescripcion: "calc_comisiones_meta_descripcion",
  },
  {
    slug: "rentabilidad-anualizada",
    clave: "rentabilidad",
    ruta: "/calculadoras/rentabilidad-anualizada",
    claveNombre: "calc_rentabilidad_nombre",
    claveMiga: "calc_rentabilidad_miga",
    claveTarjetaDesc: "calc_rentabilidad_tarjeta_desc",
    claveH1: "calc_rentabilidad_h1",
    claveMetaTitulo: "calc_rentabilidad_meta_titulo",
    claveMetaDescripcion: "calc_rentabilidad_meta_descripcion",
  },
  {
    slug: "activos",
    clave: "activos",
    ruta: "/calculadoras/activos",
    claveNombre: "calc_activos_nombre",
    claveMiga: "calc_activos_miga",
    claveTarjetaDesc: "calc_activos_tarjeta_desc",
    claveH1: "calc_activos_h1",
    claveMetaTitulo: "calc_activos_meta_titulo",
    claveMetaDescripcion: "calc_activos_meta_descripcion",
  },
] as const;

export function calculadoraPorSlug(slug: string): Calculadora | undefined {
  return CALCULADORAS.find((c) => c.slug === slug);
}

export function calculadoraPorClave(clave: ClaveCalculadora): Calculadora {
  const encontrada = CALCULADORAS.find((c) => c.clave === clave);
  if (!encontrada) throw new Error(`Calculadora desconocida: ${clave}`);
  return encontrada;
}

export function calculadorasPublicadas(conActivos: boolean): readonly Calculadora[] {
  return conActivos ? CALCULADORAS : CALCULADORAS.filter((c) => c.clave !== "activos");
}

export function otrasCalculadoras(slug: string, conActivos = true): Calculadora[] {
  return calculadorasPublicadas(conActivos).filter((c) => c.slug !== slug);
}
