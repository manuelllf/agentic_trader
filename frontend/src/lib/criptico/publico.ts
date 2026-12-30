import type { Entrega, Idioma, Segmento } from "./tipos";
import { fechaMadrid } from "./reloj";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
// Lo que el archivo pinta de cada acertijo sin pedirlo uno a uno: la pista nunca lleva la respuesta.
export type EntradaIndice = {
  numero: number; fecha: string; nivel: "facil" | "media" | "dificil"; longitud: number; pista: Segmento[];
};

export async function listarPublicados(idioma: Idioma): Promise<EntradaIndice[]> {
  const respuesta = await fetch(`${API_URL}/criptico/indice?idioma=${idioma}`, { next: { revalidate: 300 } });
  if (!respuesta.ok) throw new Error("Criptico API unavailable");
  const indice: EntradaIndice[] = await respuesta.json();
  return indice.filter(entrada => entrada.fecha <= fechaMadrid());
}

/** `pasado`: anterior al de hoy, ya con su explicación. No cambia más, así que se guarda un día. */
export async function leerPublicado(idioma: Idioma, numero?: string, pasado = false): Promise<Entrega | null> {
  if (numero !== undefined && (!/^[1-9]\d*$/.test(numero) || !Number.isSafeInteger(Number(numero)))) return null;
  const camino = numero === undefined ? "hoy" : `numero/${numero}`;
  // Un acertijo publicado no cambia: cinco minutos de caché evitan una llamada a la API por visita.
  const respuesta = await fetch(`${API_URL}/criptico/${camino}?idioma=${idioma}`, { next: { revalidate: pasado ? 86400 : 300 } });
  if (respuesta.status === 404) return null;
  if (!respuesta.ok) throw new Error("Criptico API unavailable");
  const entrega: Entrega = await respuesta.json();
  return entrega.acertijo.fecha <= fechaMadrid() ? entrega : null;
}

export async function proximaFecha(idioma: Idioma): Promise<string | null> {
  const respuesta = await fetch(`${API_URL}/criptico/proximo?idioma=${idioma}`, { next: { revalidate: 300 } });
  if (respuesta.status === 404) return null;
  if (!respuesta.ok) throw new Error("Criptico API unavailable");
  const { fecha }: { fecha: string } = await respuesta.json();
  return fecha;
}
