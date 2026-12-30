// Tema por ruta: lo público y los accesos siempre en claro; las pantallas de dentro, según la sesión.
// `data-theme="light"` es el sello que ya respetan todas las hojas (sin sello = el sistema manda).
import { quitarIdioma } from "@/i18n/rutas";

export type TemaRuta = "claro" | "segunSesion" | "sistema";

// Prefijos de dentro: tras entrar con sesión, siguen el modo del sistema. Todo lo demás va en claro.
// Solo el panel va al sistema siempre, también sin sesión.
const PREFIJOS_SISTEMA = ["/admin"];
const PREFIJOS_SESION = ["/cuenta", "/crear", "/mias", "/privadas", "/ficha"];
// Cuenta se ve también sin sesión, como en la app: ahí sigue al sistema.
const SIN_SESION_AL_SISTEMA = "/cuenta";

export function temaDeRuta(ruta: string): TemaRuta {
  const limpia = ruta.length > 1 ? ruta.replace(/\/+$/, "") : ruta;
  const base = quitarIdioma(limpia);
  if (PREFIJOS_SISTEMA.some((p) => base === p || base.startsWith(`${p}/`))) return "sistema";
  if (base === "/liga" || PREFIJOS_SESION.some((p) => base === p || base.startsWith(`${p}/`))) return "segunSesion";
  return "claro";
}

/**
 * Sin sesión en una ruta según sesión: las hojas no distinguen ese caso solo con `data-theme`
 * (lo público siempre va en claro), así que el fondo de portada cuelga de esta marca común.
 */
export function atributoSinSesion(ruta: string, conSesion: boolean): boolean {
  return temaDeRuta(ruta) === "segunSesion" && !conSesion;
}

/** El valor de `data-theme` en esa ruta: "light" para forzar claro, null para seguir al sistema. */
export function atributoTema(ruta: string, conSesion: boolean): "light" | null {
  const tema = temaDeRuta(ruta);
  if (tema === "claro") return "light";
  if (tema === "segunSesion" && !conSesion) {
    return quitarIdioma(ruta.replace(/(.)\/+$/, "$1")) === SIN_SESION_AL_SISTEMA ? null : "light";
  }
  return null;
}

// Misma clave que guarda la sesión de Supabase (lib/liga/supabase.ts): sin leerla, /liga saldría oscura con sesión.
export const CLAVE_SESION = "liguilla-sesion";

// Misma clave que recuerda si el menú lateral quedó contraído (_ui/Lateral.tsx), para aplicarlo antes de pintar.
export const CLAVE_BARRA = "liga-barra";

export function haySesionGuardada(): boolean {
  try {
    return localStorage.getItem(CLAVE_SESION) !== null;
  } catch {
    return false;
  }
}

let entrando = false;

/** Mientras se saluda, el acceso ya viste el tema de la app; devuelve cómo dejar de hacerlo. */
export function vestirDeApp(): () => void {
  entrando = true;
  aplicarTema("/liga", true);
  return () => { entrando = false; };
}

export function aplicarTema(rutaPedida: string, sesionPedida: boolean): void {
  if (typeof document === "undefined") return;
  const ruta = entrando ? "/liga" : rutaPedida;
  const conSesion = entrando || sesionPedida;
  const valor = atributoTema(ruta, conSesion);
  const raiz = document.documentElement;
  if (valor) raiz.setAttribute("data-theme", valor);
  else raiz.removeAttribute("data-theme");
  if (atributoSinSesion(ruta, conSesion)) raiz.setAttribute("data-sin-sesion", "");
  else raiz.removeAttribute("data-sin-sesion");
  // La barra del navegador acompaña: en claro forzado se apaga la meta de oscuro y sin forzar se restaura.
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    const original = meta.dataset.mediaOriginal ?? meta.media;
    meta.dataset.mediaOriginal = original;
    meta.media = valor ? (original.includes("dark") ? "not all" : "all") : original;
  });
}

// Antes de la primera pintura (script inline del layout raíz): misma regla, sin esperar a React.
// La barra contraída se marca aquí también: tras pintar, el cambio de ancho sí animaría.
export const SCRIPT_TEMA_RUTA = `try{var p=location.pathname.replace(/\\/+$/,"")||"/";if(p==="/en")p="/";else if(p.startsWith("/en/"))p=p.slice(3);var s=${JSON.stringify(PREFIJOS_SISTEMA)};var f=${JSON.stringify(PREFIJOS_SESION)};var enSistema=s.some(function(x){return p===x||p.startsWith(x+"/")});var segun=p==="/liga"||f.some(function(x){return p===x||p.startsWith(x+"/")});var sesion=localStorage.getItem("${CLAVE_SESION}");var claro=!enSistema&&(!segun||(!sesion&&p!=="${SIN_SESION_AL_SISTEMA}"));if(claro)document.documentElement.setAttribute("data-theme","light");else document.documentElement.removeAttribute("data-theme");if(segun&&!sesion)document.documentElement.setAttribute("data-sin-sesion","");else document.documentElement.removeAttribute("data-sin-sesion");try{if(segun&&localStorage.getItem("${CLAVE_BARRA}")==="contraida")document.documentElement.setAttribute("data-barra","contraida");}catch(e){}}catch(e){}`;
