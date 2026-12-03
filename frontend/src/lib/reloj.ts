import { useSyncExternalStore } from "react";

const MINUTO = 60_000;

function minutoActual(): number {
  return Math.floor(Date.now() / MINUTO);
}

// Avisa cada minuto: quien usa la hora se vuelve a pintar sin leer el reloj durante el render.
function suscribirMinuto(avisar: () => void): () => void {
  const id = setInterval(avisar, MINUTO);
  return () => clearInterval(id);
}

/** La hora actual en milisegundos, redondeada al minuto y puesta al día cada minuto. */
export function useAhora(): number {
  return useSyncExternalStore(suscribirMinuto, minutoActual, minutoActual) * MINUTO;
}
