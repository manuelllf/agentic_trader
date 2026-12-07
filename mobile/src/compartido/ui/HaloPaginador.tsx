import { useImperativeHandle, useState, type Ref } from "react";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";
import { mezclarColores } from "@/compartido/ui/coloresEscudo";

export type MandoHalo = { mover: (posicion: number) => void };

/** Halo que sigue al dedo entre los colores del paginador sin repintar las páginas al deslizar. */
export function HaloPaginador({ colores, pagina, ref }: { colores: string[]; pagina: number; ref: Ref<MandoHalo> }) {
  const [posicion, setPosicion] = useState<number | null>(null);
  useImperativeHandle(ref, () => ({ mover: setPosicion }), []);
  if (colores.length === 0) return <HaloAmbiental />;
  // La última posición vale mientras coincida con la página; tras un salto por código manda la página.
  const donde = posicion !== null && Math.round(posicion) === pagina ? posicion : pagina;
  return <HaloAmbiental colorHex={mezclarColores(colores, donde)} pagina />;
}
