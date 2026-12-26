// Mientras se cierra la sesión, el fetch de la librería no sale a la red para las rutas de auth:
// aborta lo que va en vuelo de auth y responde al momento (logout como éxito, refresco como rechazo
// definitivo), para que signOut({ scope: "local" }) acabe por su camino normal en milisegundos
// aunque la red esté muda, dé 5xx o no llegue. Al apagar la bandera, la red vuelve a ser la real
// (la revocación del token viejo va entonces en segundo plano): a partir de ahí manda el token.
// El resto de peticiones no cambia ni se aborta.
//
// Al cerrar, el refresh token de la sesión que se va queda retirado (en memoria, hasta que la app
// se cierra): un refresco que lo lleve no sale nunca, venga cuando venga (lectura lenta del
// llavero o tick del temporizador que ya iban en marcha), y si ya iba en vuelo su respuesta se
// tira y se sustituye por un fallo de red. Ese fallo (fetch que lanza) la librería lo trata como
// reintentable (AuthRetryableFetchError) y no llama a _removeSession, así que no puede borrar la
// sesión nueva que haya entrado; y la caché de fallos reintentables es por token, así que el
// refresco de la sesión nueva no queda retenido más allá del turno en que este falla al momento.
// Lo que no es auth no se toca.
let cerrandoSesion = false;
const peticionesEnVuelo = new Set<AbortController>();
const tokensRetirados = new Set<string>();
// Refresh tokens que este proceso ha visto desde el último cierre (leídos o escritos por el
// adaptador de almacenamiento, o enviados en un refresco). Solo en memoria: nunca se registran.
const tokensVistos = new Set<string>();

export function retirarTokenRefresco(token: string | null | undefined): void {
  if (token) tokensRetirados.add(token);
}

export function apuntarTokenRefresco(token: unknown): void {
  if (typeof token === "string" && token) tokensVistos.add(token);
}

/** Al cerrar, todo lo visto pasa a retirado (también el token anterior de la misma sesión,
 *  rotado antes del cierre) y el conjunto de vistos empieza vacío. Un token nuevo (otra
 *  cuenta, o la misma entrando otra vez) no está en ninguno de los dos conjuntos. */
export function retirarTokensVistos(): void {
  for (const token of tokensVistos) tokensRetirados.add(token);
  tokensVistos.clear();
}

export function empezarCierreRed(): void {
  cerrandoSesion = true;
  for (const controlador of [...peticionesEnVuelo]) controlador.abort();
}

export function terminarCierreRed(): void {
  cerrandoSesion = false;
}

function errorAbortada(): Error {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

function falloDeRed(): TypeError {
  return new TypeError("Network request failed");
}

function respuestaDuranteCierre(url: string): Response {
  const json = (cuerpo: unknown, estado: number) =>
    new Response(JSON.stringify(cuerpo), { status: estado, headers: { "Content-Type": "application/json" } });
  if (url.includes("/logout")) return json({}, 200);
  // Rechazo definitivo (400, no reintentable): el refresco se rinde al momento y retira la sesión.
  if (url.includes("/token")) {
    return json({ msg: "Sesión cerrada", error_description: "Sesión cerrada" }, 400);
  }
  return json({ msg: "Sesión cerrada" }, 401);
}

type InitFetch = RequestInit & { signal?: AbortSignal | null };

function tokenRefrescoDe(init?: InitFetch): string | null {
  const cuerpo = init?.body;
  if (typeof cuerpo === "string") {
    try {
      const datos = JSON.parse(cuerpo) as { refresh_token?: unknown };
      return typeof datos.refresh_token === "string" ? datos.refresh_token : null;
    } catch {
      return null;
    }
  }
  if (cuerpo instanceof URLSearchParams) return cuerpo.get("refresh_token");
  return null;
}

export async function fetchSupabase(entrada: string | URL | Request, init?: InitFetch): Promise<Response> {
  const url = typeof entrada === "string"
    ? entrada
    : entrada instanceof URL
      ? entrada.href
      : entrada.url;
  const esAuth = url.includes("/auth/v1/");
  if (cerrandoSesion && esAuth) return respuestaDuranteCierre(url);

  const tokenRefresco = esAuth && url.includes("grant_type=refresh_token") ? tokenRefrescoDe(init) : null;
  if (tokenRefresco && tokensRetirados.has(tokenRefresco)) throw falloDeRed();
  apuntarTokenRefresco(tokenRefresco);

  const controlador = new AbortController();
  if (init?.signal?.aborted) throw errorAbortada();
  init?.signal?.addEventListener("abort", () => controlador.abort(), { once: true });
  if (esAuth) peticionesEnVuelo.add(controlador);
  try {
    const respuesta = await globalThis.fetch(entrada, { ...init, signal: controlador.signal });
    // Si el token se retiró mientras iba en vuelo, esta respuesta es de la sesión vieja: se tira.
    if (tokenRefresco && tokensRetirados.has(tokenRefresco)) throw falloDeRed();
    return respuesta;
  } finally {
    peticionesEnVuelo.delete(controlador);
  }
}
