import { claseSigno } from "@vennett/liga-dominio";

/** Color semántico de una rentabilidad según la cifra redondeada que se muestra (0,0 queda neutro). */
export function claseRetorno(valor: number | null | undefined, decimales = 1): "bien" | "mal" | "" {
  if (valor == null || !Number.isFinite(Number(valor))) return "";
  const signo = claseSigno(valor, decimales);
  return signo === "up" ? "bien" : signo === "dn" ? "mal" : "";
}
