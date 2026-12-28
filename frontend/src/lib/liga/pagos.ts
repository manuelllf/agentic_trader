import { fetchPrivado } from "./avisoAal2";
import { browserLocale } from "../../i18n/locale";
// Cliente de `POST /liga/pagos/lemon/checkout`. La compra va a Lemon; aquí solo se pide la URL.
import { tokenSesion } from "./supabase";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type ProductoPago = "mensual" | "media_temporada" | "temporada" | "pack_liga";
export type Suscripcion = {
  estado: "activa" | "cancelada" | "atrasada" | "impagada" | "pausada" | "caducada";
  producto: ProductoPago | null;
  renueva_en: string | null;
  termina_en: string | null;
  tarjeta_marca: string | null;
  tarjeta_ultimos4: string | null;
  portal_url: string | null;
  tarjeta_url: string | null;
};

async function obtenerSuscripcion(): Promise<Suscripcion | { error: string }> {
  const error = "planes_suscripcion_error";
  const sesion = await tokenSesion();
  if (!sesion) return { error: "planes_entra" };
  try {
    const res = await fetchPrivado(`${API_URL}/liga/pagos/lemon/suscripcion`, {
      method: "GET", headers: { Authorization: `Bearer ${sesion.token}`,
        "Accept-Language": browserLocale() },
      cache: "no-store",
    });
    if (res.status === 409) return { error: "planes_suscripcion_no_disponible" };
    if (res.status === 503) return { error: "planes_pago_no_disponible" };
    if (!res.ok) return { error };
    const dato: unknown = await res.json();
    if (!dato || typeof dato !== "object" || Array.isArray(dato)) return { error };
    return dato as Suscripcion;
  } catch {
    return { error };
  }
}

export async function leerSuscripcion(): Promise<Suscripcion | { error: string }> {
  const res = await obtenerSuscripcion();
  if (!("error" in res) && !["activa", "cancelada", "atrasada", "impagada", "pausada",
    "caducada"].includes(res.estado)) return { error: "planes_suscripcion_error" };
  return res;
}

/** URL de la pantalla de pago de Lemon, o el motivo por el que no se puede abrir. */
export async function abrirPago(producto: ProductoPago): Promise<{ url: string } | { error: string }> {
  const sesion = await tokenSesion();
  if (!sesion) return { error: "planes_entra" };
  try {
    const res = await fetchPrivado(`${API_URL}/liga/pagos/lemon/checkout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sesion.token}`, "Accept-Language": browserLocale(),
        "Content-Type": "application/json" },
      body: JSON.stringify({ producto }),
      cache: "no-store",
    });
    if (res.status === 409) return { error: "planes_ya_pro" };
    if (res.status === 503) return { error: "planes_pago_no_disponible" };
    if (!res.ok) return { error: "planes_pago_error" };
    const cuerpo = (await res.json()) as { url?: string };
    if (!cuerpo.url) return { error: "planes_pago_error" };
    return { url: cuerpo.url };
  } catch {
    return { error: "planes_pago_error" };
  }
}
