import { NextResponse, type NextRequest } from "next/server";
import { acceptLanguage, CABECERA_IDIOMA_RUTA, idiomaDeRuta, LOCALE_COOKIE, normalizeLocale, paginaPublicaIdioma } from "./i18n/locale";
import { esRutaTraducible, quitarIdioma, rutaCanonicaEnIngles, rutaCanonicaScreener } from "./i18n/rutas";
import { clasificarBotIA } from "./lib/botsIA";
import { esCascaraApp, esPaginaPublicaCacheable, PARAM_IDIOMA_REWRITE } from "./lib/cachePublica";
import { destinoMarkdown } from "./lib/markdown/rutas";

// CSP con nonce (plan §14/§15, tarea 8.1). La política completa va en modo "solo informe" y los
// avisos llegan a `/api/csp-report`, que los deja en el log del servidor (evento `csp_violacion`).
// No se puede exigir una CSP parcial (solo frame-ancestors): si la respuesta lleva
// "Content-Security-Policy" sin script-src, Next deja sus scripts inline sin nonce (comprobado en
// local y en Vercel). Hasta exigir la completa, el clickjacking lo corta X-Frame-Options. Para
// exigirla, con unos días sin avisos: la respuesta pasa a llevar `csp` en "Content-Security-Policy".
//
// OJO antes de exigir: comprobado con `npm run build` + `npm run start` que las rutas
// PRE-renderizadas en build (la portada, `/admin`…) no llevan nonce en el script inline de
// hidratación de Next (`__next_f`), porque en build no hay petición y por tanto no hay nonce. Con
// 'strict-dynamic' eso rompería esas páginas si se exige ya. O se revisa que no salten avisos en
// esas rutas concretas, o se las pasa a render dinámico (`export const dynamic = "force-dynamic"`)
// antes de exigir.
//
// `next.config.ts` manda HSTS, X-Frame-Options (corta el clickjacking) y demás cabeceras de
// endurecimiento, pero ninguna `Content-Security-Policy`: en Vercel esa cabecera estática llega al
// render, Next lee de ella el nonce antes que de la Report-Only y los scripts salían sin él. Al
// exigir la política, el `frame-ancestors` de abajo ya cubre el clickjacking.
//
// El nonce por petición es el patrón oficial de Next (app router): se manda tanto en la cabecera
// de la petición (de ahí lo lee `getScriptNonceFromHeader` para los scripts inline que genera el
// propio Next — RSC payload, hidratación) como en la de la respuesta (de ahí lo lee el navegador
// para permitir esos mismos scripts). Ver docs de Next 15 "Content Security Policy".

function generarNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64");
}

/** wss:// a partir de la URL https de Supabase (Realtime va por WebSocket). */
function comoWebSocket(httpsUrl: string): string | null {
  if (!httpsUrl.startsWith("https://")) return null;
  return `wss://${httpsUrl.slice("https://".length)}`;
}

// Páginas que existieron y ya no están: se contestan 410 para que los buscadores las saquen del índice.
const RETIRADAS = /^(?:\/en)?\/(?:planes|premios?|premio-anual|(?:aprender|learn)\/el-premio|legal\/bases-premio)(?:\.md|\/.*)?$/;

// Rutas renombradas: 308 permanente para conservar el posicionamiento y no romper enlaces.
const REDIRECCIONES: Record<string, string> = {
  "/aprender/que-es-la-liga": "/aprender/que-es-vennett",
  "/en/aprender/que-es-la-liga": "/en/learn/what-is-vennett",
  "/aprender/que-es-la-liga.md": "/aprender/que-es-vennett.md",
  "/en/aprender/que-es-la-liga.md": "/en/learn/what-is-vennett.md",
  "/asistentes": "/mcp",
  "/en/assistants": "/en/mcp",
};

// Prefijos renombrados con subrutas: el índice cambia de ruta y el detalle conserva su slug.
const PREFIJOS_REDIRECCION: Record<string, string> = {
  "/pantallas": "/screener",
  "/en/pantallas": "/en/screener",
  "/en/screens": "/en/screener",
};

// La página vive en la carpeta /pantallas, pero su URL pública es /screener.
function destinoPantallas(ruta: string): string | null {
  if (ruta === "/screener") return "/pantallas";
  if (ruta.startsWith("/screener/")) return `/pantallas${ruta.slice("/screener".length)}`;
  return null;
}

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const bot = clasificarBotIA(request.headers.get("user-agent"));
  if (bot) {
    console.log(JSON.stringify({ evento: "bot_ia", nombre: bot.nombre, tipo: bot.tipo, ruta: pathname }));
  }
  if (RETIRADAS.test(pathname)) {
    return new NextResponse("Gone", { status: 410, headers: { "X-Robots-Tag": "noindex, nofollow", "Content-Type": "text/plain; charset=utf-8" } });
  }
  const sinBarra = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const destinoRedireccion = REDIRECCIONES[sinBarra];
  if (destinoRedireccion) {
    const url = new URL(destinoRedireccion, request.url);
    url.search = request.nextUrl.search;
    return NextResponse.redirect(url, 308);
  }
  const prefijo = Object.keys(PREFIJOS_REDIRECCION).find((p) => sinBarra === p || sinBarra.startsWith(`${p}/`));
  if (prefijo) {
    const url = new URL(`${PREFIJOS_REDIRECCION[prefijo]}${sinBarra.slice(prefijo.length)}`, request.url);
    url.search = request.nextUrl.search;
    return NextResponse.redirect(url, 308);
  }
  const rutaCanonica = rutaCanonicaEnIngles(sinBarra);
  if (rutaCanonica) {
    const url = new URL(rutaCanonica, request.url);
    url.search = request.nextUrl.search;
    return NextResponse.redirect(url, 308);
  }
  const rutaScreener = rutaCanonicaScreener(sinBarra);
  if (rutaScreener) {
    const url = new URL(rutaScreener, request.url);
    url.search = request.nextUrl.search;
    return NextResponse.redirect(url, 308);
  }
  const cacheable = esPaginaPublicaCacheable(sinBarra);
  const nonce = cacheable ? null : generarNonce();

  // Orígenes propios de este despliegue (no se puede fijar un solo dominio: local, PRE y PROD
  // usan API y Supabase distintos, y la CSP se calcula en tiempo de petición, no de build).
  const apiUrl = process.env.NEXT_PUBLIC_API_URL_VIA_EDGE === "1" ? "" : (process.env.NEXT_PUBLIC_API_URL || "");
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseWs = supabaseUrl ? comoWebSocket(supabaseUrl) : null;
  const connectSrc = ["'self'", apiUrl, supabaseUrl, supabaseWs].filter(Boolean).join(" ");

  // Las páginas cacheadas en CDN no pueden llevar nonce: el HTML guardado quedaría desfasado con la cabecera.
  const scriptSrc = cacheable
    ? "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com"
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://challenges.cloudflare.com`;

  const csp = [
    "default-src 'self'",
    scriptSrc,
    // Tailwind v4 compila a CSS de verdad (sin runtime), pero el estilo en línea (`style={{...}}`,
    // usado en Escudo.tsx y otros) va por el atributo `style`, que solo permite 'unsafe-inline'
    // (los nonce de CSP no cubren ese atributo). Google Fonts (Fraunces, salas /admin) carga su
    // hoja con un <link> a fonts.googleapis.com.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob:",
    // Fraunces (letra de las salas) sirve los ficheros de letra desde fonts.gstatic.com.
    "font-src 'self' https://fonts.gstatic.com",
    `connect-src ${connectSrc}`,
    // El arranque lanza la cadena de la pantalla en un worker creado desde un blob.
    "worker-src 'self' blob:",
    "frame-src 'self' https://challenges.cloudflare.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "report-uri /api/csp-report",
    "report-to csp",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  const idiomaRuta = idiomaDeRuta(request.nextUrl.pathname);
  const rutaMd = destinoMarkdown(pathname);
  if (idiomaRuta) requestHeaders.set(CABECERA_IDIOMA_RUTA, "en");
  else if (rutaMd || paginaPublicaIdioma(request.nextUrl.pathname)) requestHeaders.set(CABECERA_IDIOMA_RUTA, "es");
  else requestHeaders.delete(CABECERA_IDIOMA_RUTA);
  if (cacheable) {
    requestHeaders.delete("x-nonce");
    requestHeaders.delete("Content-Security-Policy-Report-Only");
    requestHeaders.delete("Content-Security-Policy");
  } else {
    requestHeaders.set("x-nonce", nonce!);
    // En petición: de aquí lo lee Next para firmar sus propios scripts inline con este nonce.
    requestHeaders.set("Content-Security-Policy-Report-Only", csp);
    // Solo en la petición y con el nombre estándar: en Vercel Next no encuentra el nonce con el nombre
    // Report-Only y los scripts salían sin él. La respuesta sigue siendo solo informe.
    requestHeaders.set("Content-Security-Policy", csp);
  }

  // Las páginas públicas con versión en inglés comparten fichero con la española: `/en/liga` sirve `/liga`
  // con el idioma marcado en la cabecera. Lo que no está en la lista da 404 en inglés.
  const baseReescrita = rutaMd
    ?? (idiomaRuta && esRutaTraducible(pathname) ? quitarIdioma(pathname) : null);
  const reescrita = baseReescrita
    ? destinoPantallas(baseReescrita) ?? baseReescrita
    : idiomaRuta ? null : destinoPantallas(pathname);
  const tieneParamIdioma = cacheable && request.nextUrl.searchParams.has(PARAM_IDIOMA_REWRITE);
  // La carcasa de la app se guarda por idioma: su URL reescrita lleva el idioma resuelto
  // (cookie o Accept-Language) para que la CDN no mezcle la versión española con la inglesa.
  const esCascara = esCascaraApp(sinBarra);
  const localeShell = esCascara
    ? idiomaRuta
      ?? normalizeLocale(request.cookies.get(LOCALE_COOKIE)?.value)
      ?? acceptLanguage(request.headers.get("accept-language"))
    : null;
  if (esCascara && localeShell) requestHeaders.set(CABECERA_IDIOMA_RUTA, localeShell);
  let response: NextResponse;
  if (!reescrita && esCascara && localeShell) {
    const url = request.nextUrl.clone();
    url.searchParams.set(PARAM_IDIOMA_REWRITE, localeShell);
    response = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
  } else if (reescrita) {
    const url = request.nextUrl.clone();
    url.pathname = reescrita;
    // Evita colisión de caché CDN si la clave usa la URL interna tras el rewrite.
    if (cacheable && idiomaRuta === "en") url.searchParams.set(PARAM_IDIOMA_REWRITE, "en");
    else url.searchParams.delete(PARAM_IDIOMA_REWRITE);
    response = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
  } else if (tieneParamIdioma) {
    const url = request.nextUrl.clone();
    url.searchParams.delete(PARAM_IDIOMA_REWRITE);
    response = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
  } else {
    response = NextResponse.next({ request: { headers: requestHeaders } });
  }
  const locale = normalizeLocale(requestHeaders.get(CABECERA_IDIOMA_RUTA))
    ?? normalizeLocale(request.cookies.get(LOCALE_COOKIE)?.value)
    ?? acceptLanguage(request.headers.get("accept-language"));
  response.headers.set("Content-Language", locale);
  // En las páginas cacheables o con el idioma fijado por URL no se varía por cookie ni idioma.
  if (!cacheable && !idiomaRuta && !rutaMd && pathname !== "/llms.txt") response.headers.append("Vary", "Accept-Language, Cookie");
  // En respuesta, de aquí lo lee el navegador: la política completa solo informa.
  response.headers.set("Content-Security-Policy-Report-Only", csp);
  response.headers.set("Reporting-Endpoints", 'csp="/api/csp-report"');
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=()",
  );

  return response;
}

export const config = {
  matcher: [
    // Todo salvo los estáticos de Next y los ficheros servidos tal cual (iconos, manifest, el
    // service worker): ahí no hay HTML que lea un nonce, así que generarlo es coste sin uso.
    "/((?!_next/static|_next/image|favicon\\.(?:ico|svg)|marca\\.svg|correo/|icon-|apple-touch-icon|apple-splash-|sw\\.js|manifest\\.(?:json|webmanifest)|api/v(?:/|$)).*)",
  ],
};
