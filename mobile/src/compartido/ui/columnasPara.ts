import { medidas } from "@vennett/tokens";

/**
 * Cuántas columnas caben en un ancho dado. Se mide el ancho disponible, nunca el tipo de
 * dispositivo: un iPad en ventana estrecha se comporta como un teléfono.
 */
export function columnasPara(ancho: number): number {
  const util = ancho - 2 * medidas.margenMin;
  const cuantas = Math.floor((util + medidas.colGap) / (medidas.colMin + medidas.colGap));
  return Math.max(1, cuantas);
}
