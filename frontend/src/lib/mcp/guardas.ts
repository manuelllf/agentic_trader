// Guardas que van delante de cualquier handler MCP: interruptor, origen, tamaño y límite de tasa.
// Es un decorador sobre `(Request) => Response`: el protocolo lo resuelve `mcp-handler`, esto no lo toca.

export const ORIGENES_PERMITIDOS = ["https://vennett.app", "https://www.vennett.app"];
const ORIGEN_LOCAL = /^https?:\/\/localhost(:\d+)?$/;
export const MAX_BYTES = 16 * 1024;

/**
 * Peticiones por minuto que aplica cada servidor; la página `/mcp` publica estos mismos números.
 * El tope por IP es alto porque todos los usuarios de un asistente llegan desde unas pocas IP suyas.
 */
export const LIMITES_MINUTO = { publicoPorIp: 600, personalPorIp: 600, personalPorCuenta: 120 } as const;

type Ventana = { inicio: number; n: number };
const ventanas = new Map<string, Ventana>();

/**
 * Límite en memoria por instancia: frena ráfagas, no es un límite global. El límite firme va en
 * el WAF de Vercel (docs/liguilla/mcp-y-agentes-dic2026.md, 4.5).
 */
export function superaLimite(clave: string, maximo: number, ventanaMs = 60_000, ahora = Date.now()): boolean {
  if (ventanas.size > 5000) {
    for (const [k, v] of ventanas) if (ahora - v.inicio > ventanaMs) ventanas.delete(k);
  }
  const v = ventanas.get(clave);
  if (!v || ahora - v.inicio > ventanaMs) {
    ventanas.set(clave, { inicio: ahora, n: 1 });
    return false;
  }
  v.n += 1;
  return v.n > maximo;
}

export function reiniciarLimites(): void {
  ventanas.clear();
}

export function ipDe(request: Request): string {
  const reenviada = request.headers.get("x-forwarded-for");
  return (reenviada?.split(",")[0] ?? request.headers.get("x-real-ip") ?? "desconocida").trim();
}

const texto = (status: number, cuerpo: string, extra: Record<string, string> = {}) =>
  new Response(cuerpo, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...extra } });

export type OpcionesGuardas = {
  habilitado: () => boolean;
  /** Peticiones por minuto y por IP. */
  porMinutoIp: number;
};

export type Manejador = (request: Request) => Response | Promise<Response>;

/** Límite por titular, detrás de la autenticación (`request.auth` lo pone `withMcpAuth`). */
export function conLimitePorUsuario(manejador: Manejador, porMinuto: number): Manejador {
  return (request) => {
    const sujeto = request.auth?.extra?.sub;
    if (typeof sujeto === "string" && superaLimite(`usuario:${sujeto}`, porMinuto)) {
      return texto(429, "Too many requests\n", { "Retry-After": "60" });
    }
    return manejador(request);
  };
}

type Mensaje = { id?: unknown; method?: unknown; params?: { requestId?: unknown } } | null;

/** Quita de un lote lo que el propio lote cancela: nunca tendría respuesta y la conexión no se cerraría. */
export function sinCanceladas(cuerpo: string): string | null {
  if (!cuerpo.trimStart().startsWith("[")) return cuerpo;
  let lote: unknown;
  try { lote = JSON.parse(cuerpo); } catch { return cuerpo; }
  const mensajes = lote as Mensaje[];
  const canceladas = new Set(mensajes.filter((m) => m?.method === "notifications/cancelled").map((m) => m?.params?.requestId));
  if (!canceladas.size) return cuerpo;
  const quedan = mensajes.filter((m) => m?.method !== "notifications/cancelled" && !(m?.method !== undefined && m?.id !== undefined && canceladas.has(m.id)));
  return quedan.length ? JSON.stringify(quedan) : null;
}

export function conGuardas(manejador: Manejador, { habilitado, porMinutoIp }: OpcionesGuardas): Manejador {
  return async (request) => {
    if (!habilitado()) return texto(404, "Not Found\n");

    const origen = request.headers.get("origin");
    if (origen && !ORIGENES_PERMITIDOS.includes(origen) && !ORIGEN_LOCAL.test(origen)) return texto(403, "Forbidden origin\n");

    if (superaLimite(`ip:${ipDe(request)}`, porMinutoIp)) return texto(429, "Too many requests\n", { "Retry-After": "60" });

    if (request.method === "POST") {
      const declarado = Number(request.headers.get("content-length") ?? "0");
      if (declarado > MAX_BYTES) return texto(413, "Request too large\n");
      const cuerpo = await request.clone().text();
      if (cuerpo.length > MAX_BYTES) return texto(413, "Request too large\n");
      const limpio = sinCanceladas(cuerpo);
      if (limpio === null) return new Response(null, { status: 202 });
      if (limpio !== cuerpo) {
        const cabeceras = new Headers(request.headers);
        cabeceras.delete("content-length");
        return manejador(new Request(request.url, { method: "POST", headers: cabeceras, body: limpio, signal: request.signal }));
      }
    }
    return manejador(request);
  };
}
