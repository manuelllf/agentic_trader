import { NextResponse, type NextRequest } from "next/server";
import { acceptLanguage, CABECERA_IDIOMA_RUTA, idiomaDeRuta, LOCALE_COOKIE, normalizeLocale, paginaPublicaIdioma } from "./i18n/locale";
import { esRutaTraducible, quitarIdioma } from "./i18n/rutas";
import { clasificarBotIA } from "./lib/botsIA";
import { destinoMarkdown } from "./lib/markdown/rutas";

// CSP con nonce (plan §14/§15, tarea 8.1). La política completa va en modo "solo informe" y los
// avisos llegan a `/api/csp-report`, que los deja en el log del servidor (evento `csp_violacion`).
// Ya se exige la parte que no puede romper la página: frame-ancestors, base-uri, object-src y
// form-action. Para exigir también scripts y estilos, cuando unos días en producción no muestren
// avisos: la respuesta pasa a llevar `csp` en "Content-Security-Policy" en vez de POLITICA_EXIGIDA.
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
const POLITICA_EXIGIDA = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'";
// Trusted Types solo informa: así se ve qué código de Next o de terceros escribe HTML sin tipar.
const POLITICA_TRUSTED_TYPES = "require-trusted-types-for 'script'; report-uri /api/csp-report; report-to csp";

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
const RETIRADAS = /^(?:\/en)?\/(?:planes|premios?|premio-anual)(?:\/.*)?$/;

// Guías renombradas: 308 permanente para conservar el posicionamiento y no romper enlaces.
const REDIRECCIONES: Record<string, string> = {
  "/aprender/que-es-la-liga": "/aprender/que-es-vennett",
  "/en/aprender/que-es-la-liga": "/en/aprender/que-es-vennett",
  "/aprender/que-es-la-liga.md": "/aprender/que-es-vennett.md",
  "/en/aprender/que-es-la-liga.md": "/en/aprender/que-es-vennett.md",
};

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
  const nonce = generarNonce();

  // Orígenes propios de este despliegue (no se puede fijar un solo dominio: local, PRE y PROD
  // usan API y Supabase distintos, y la CSP se calcula en tiempo de petición, no de build).
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "";
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseWs = supabaseUrl ? comoWebSocket(supabaseUrl) : null;
  const connectSrc = ["'self'", apiUrl, supabaseUrl, supabaseWs].filter(Boolean).join(" ");

  const csp = [
    "default-src 'self'",
    // 'strict-dynamic' + nonce: los scripts que el propio Next inyecta (con el nonce) pueden a su
    // vez cargar los suyos (chunks) sin tener que listarlos uno a uno.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://challenges.cloudflare.com`,
    // Tailwind v4 compila a CSS de verdad (sin runtime), pero el estilo en línea (`style={{...}}`,
    // usado en Escudo.tsx y otros) va por el atributo `style`, que solo permite 'unsafe-inline'
    // (los nonce de CSP no cubren ese atributo). Google Fonts (Fraunces, salas /admin) carga su
    // hoja con un <link> a fonts.googleapis.com.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob:",
    // Fraunces (letra de las salas) sirve los ficheros de letra desde fonts.gstatic.com.
    "font-src 'self' https://fonts.gstatic.com",
    `connect-src ${connectSrc}`,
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
  requestHeaders.set("x-nonce", nonce);
  // En petición: de aquí lo lee Next para firmar sus propios scripts inline con este nonce.
  requestHeaders.set("Content-Security-Policy-Report-Only", csp);
  // Solo en la petición y con el nombre estándar: en Vercel Next no encuentra el nonce con el nombre
  // Report-Only y los scripts salían sin él. La respuesta sigue siendo solo informe.
  requestHeaders.set("Content-Security-Policy", csp);

  // Las páginas públicas con versión en inglés comparten fichero con la española: `/en/liga` sirve `/liga`
  // con el idioma marcado en la cabecera. Lo que no está en la lista da 404 en inglés.
  const reescrita = rutaMd
    ?? (idiomaRuta && esRutaTraducible(pathname) ? quitarIdioma(pathname) : null);
  let response: NextResponse;
  if (reescrita) {
    const url = request.nextUrl.clone();
    url.pathname = reescrita;
    response = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
  } else {
    response = NextResponse.next({ request: { headers: requestHeaders } });
  }
  const locale = normalizeLocale(requestHeaders.get(CABECERA_IDIOMA_RUTA))
    ?? normalizeLocale(request.cookies.get(LOCALE_COOKIE)?.value)
    ?? acceptLanguage(request.headers.get("accept-language"));
  response.headers.set("Content-Language", locale);
  // Con el idioma fijado por la URL (o un .md) la respuesta no varía por cabecera: así la CDN la comparte.
  if (!idiomaRuta && !rutaMd && pathname !== "/llms.txt") response.headers.append("Vary", "Accept-Language, Cookie");
  // En respuesta, de aquí lo lee el navegador: la política completa solo informa y la parte que no
  // puede romper la página (marcos, base, objetos, formularios) ya se exige.
  response.headers.set("Content-Security-Policy-Report-Only", csp);
  response.headers.set("Content-Security-Policy", POLITICA_EXIGIDA);
  response.headers.append("Content-Security-Policy-Report-Only", POLITICA_TRUSTED_TYPES);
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
    "/((?!_next/static|_next/image|favicon\\.(?:ico|svg)|marca\\.svg|correo/|icon-|apple-touch-icon|apple-splash-|sw\\.js|manifest\\.(?:json|webmanifest)).*)",
  ],
};
