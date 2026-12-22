/** Compara versiones «x.y.z». Devuelve negativo si a < b, 0 si son iguales y positivo si a > b. */
export function compararVersiones(a: string, b: string): number {
  const pedazos = (v: string) => v.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [pedazos(a), pedazos(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diferencia = (x[i] ?? 0) - (y[i] ?? 0);
    if (diferencia !== 0) return diferencia;
  }
  return 0;
}

/** true si la versión instalada es anterior a la mínima que pide el servidor. */
export function debeActualizar(instalada: string, minima: string): boolean {
  return compararVersiones(instalada, minima) < 0;
}

export type DestinoArranque = "esperar" | "actualizar" | "bienvenida" | "liga";

/** Destino al arrancar: sin red no se espera la config, pero la minima en cache sigue mandando. */
export function destinoArranque(entrada: {
  instalada: string;
  minima: string | null;
  sesion: "cargando" | "fuera" | "dentro";
  bienvenida: "si" | "no";
  configLista: boolean;
  enLinea: boolean;
  restaurando: boolean;
}): DestinoArranque {
  if (entrada.restaurando) return "esperar";
  if (entrada.sesion === "cargando") return "esperar";
  if (!entrada.configLista && entrada.enLinea) return "esperar";
  if (entrada.minima && debeActualizar(entrada.instalada, entrada.minima)) return "actualizar";
  if (entrada.sesion === "fuera" && entrada.bienvenida === "no") return "bienvenida";
  return "liga";
}
