/** E4: el servidor exige el segundo paso (403 `falta_aal2`) a quien tiene factor y entró
 * solo con la contraseña. Este módulo es el único sitio que reconoce ese 403 y avisa;
 * `fetchPrivado` lo aplica a toda petición privada de la web, venga de `llamar` o de un
 * fetch directo de un módulo. Vive aparte de `api.ts` para que importar el aviso no
 * arrastre el cliente entero (y para que los mocks parciales de `api` no lo rompan). */

export const EVENTO_FALTA_AAL2 = "vennett:falta-aal2";

let ultimoAvisoAal2 = 0;

export function avisarFaltaAal2(): void {
  const ahora = Date.now();
  if (ahora - ultimoAvisoAal2 < 5000) return;
  ultimoAvisoAal2 = ahora;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_FALTA_AAL2));
}

/** Pasa por `fetch` y, si el servidor responde el 403 de la puerta, avisa una vez a la
 * guarda de sesión. El cuerpo se clona para no gastarlo: quien llama lo lee igual. */
const CODIGOS_PUERTA = new Set(["falta_aal2", "falta_confirmar_aal2"]);

/** Decide por el campo estable `code` de la respuesta (nunca traducido), jamás por el texto:
 * el detalle visible va en es o en según el idioma y un texto no es una clave. El cuerpo se
 * clona para no gastarlo; si la respuesta no se puede clonar, pasa tal cual. */
export async function fetchPrivado(
  entrada: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const res = await fetch(entrada, init);
  if (res.status === 403 && typeof res.clone === "function") {
    const cuerpo = (await res.clone().json().catch(() => null)) as { code?: unknown } | null;
    if (typeof cuerpo?.code === "string" && CODIGOS_PUERTA.has(cuerpo.code)) {
      avisarFaltaAal2();
    }
  }
  return res;
}
