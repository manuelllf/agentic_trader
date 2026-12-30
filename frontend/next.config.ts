import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { reglasCachePublica } from "./src/lib/cachePublica";

// Cabeceras base de seguridad para TODAS las rutas (aplican igual en Vercel).
// La CSP con nonce por petición la añade `src/proxy.ts`. Aquí NO va ninguna `Content-Security-Policy`:
// en Vercel las cabeceras de este fichero llegan también al render, Next lee de ahí el nonce y, sin
// `script-src`, no encuentra ninguno y los scripts salen sin él. El clickjacking lo corta el
// `frame-ancestors` que exige el proxy; X-Frame-Options queda como respaldo de navegadores viejos.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  // El navegador no re-interpreta tipos MIME (sirve lo que dice ser).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Al navegar a terceros no se filtra la URL completa, solo el origen.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // HTTPS siempre, 2 años, con subdominios (Vercel ya lo manda en *.vercel.app; esto
  // lo garantiza también en cualquier dominio propio futuro).
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  // Aísla la ventana de las que abre otro origen; se permiten los popups propios (acceso con terceros).
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // En desarrollo el móvil entra por la IP de la LAN y Next bloquea sus recursos si falta el origen.
  allowedDevOrigins: (process.env.ALLOWED_DEV_ORIGINS ?? "192.168.1.146").split(",").map((o) => o.trim()).filter(Boolean),
  // Genera un servidor autocontenido para una imagen Docker mínima.
  output: "standalone",
  // Paquetes del monorepo escritos en TypeScript (sin compilar): Next los transpila igual que el código de la web.
  transpilePackages: ["@vennett/liga-dominio"],
  // Con paquetes fuera de frontend/, el rastreo de dependencias sube a la raíz del repositorio.
  outputFileTracingRoot: path.join(process.cwd(), ".."),
  // En la revisión local, el móvil usa el mismo origen y la API queda en loopback.
  async rewrites() {
    const api = process.env.LOCAL_REVIEW_API;
    const auth = process.env.LOCAL_REVIEW_AUTH;
    return [
      // Enlaces universales: las rutas responden 404 hasta tener los identificadores (ver lib/enlaces).
      { source: "/.well-known/apple-app-site-association", destination: "/enlaces-apple" },
      { source: "/.well-known/assetlinks.json", destination: "/enlaces-android" },
      // Descubrimiento OAuth (RFC 9728) del MCP personal; responde 404 mientras esté apagado.
      { source: "/.well-known/oauth-protected-resource/api/mcp/me", destination: "/api/mcp/recurso" },
      { source: "/.well-known/oauth-protected-resource", destination: "/api/mcp/recurso" },
      ...(api ? [{ source: "/api/review/:path*", destination: `${api}/:path*` }] : []),
      // API por el borde de Vercel (mismo origen): sin preflight ni segunda conexión.
      // Se activa con NEXT_PUBLIC_API_URL_VIA_EDGE=1 en el build; sin la variable no existe.
      ...(process.env.NEXT_PUBLIC_API_URL_VIA_EDGE === "1" && process.env.NEXT_PUBLIC_API_URL
        ? [{ source: "/api/v/:path*", destination: `${process.env.NEXT_PUBLIC_API_URL}/:path*` }]
        : []),
      ...(auth ? [{ source: "/auth/v1/:path*", destination: `${auth}/auth/v1/:path*` }] : []),
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      ...reglasCachePublica(),
      // La API por el borde nunca se guarda en la CDN: cada respuesta es de su momento.
      {
        source: "/api/v/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "Vercel-CDN-Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
  // El alias automático de Vercel no admite redirección por su API: va aquí.
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "agentic-trader-manuelllf.vercel.app" }],
        destination: "https://vennett.app/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "agentic-trader-git-main-manuelllf.vercel.app" }],
        destination: "https://vennett.app/:path*",
        permanent: true,
      },
      // La sala del agente se llamó /admin/agente: sus enlaces guardados y los avisos viejos siguen valiendo.
      { source: "/admin/agente", destination: "/admin/alpha", permanent: true },
      { source: "/admin/agente/:path*", destination: "/admin/alpha/:path*", permanent: true },
    ];
  },
};

export default createNextIntlPlugin()(nextConfig);
