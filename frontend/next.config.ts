import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Cabeceras de seguridad para TODAS las rutas (aplican igual en Vercel).
// Sin CSP completa a propósito: Next usa inline scripts y una CSP estricta exigiría
// fontanería de nonces para no romper la app — sobrediseño hoy. `frame-ancestors` sí,
// que es lo que corta el clickjacking (nadie puede meter /alpha en un iframe).
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  // El navegador no re-interpreta tipos MIME (sirve lo que dice ser).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Al navegar a terceros no se filtra la URL completa, solo el origen.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // HTTPS siempre, 2 años, con subdominios (Vercel ya lo manda en *.vercel.app; esto
  // lo garantiza también en cualquier dominio propio futuro).
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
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
      ...(api ? [{ source: "/api/review/:path*", destination: `${api}/:path*` }] : []),
      ...(auth ? [{ source: "/auth/v1/:path*", destination: `${auth}/auth/v1/:path*` }] : []),
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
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
