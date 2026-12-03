import { aasa, configDesdeEntorno } from "@/lib/enlaces/enlaces";

// Se llega desde /.well-known/apple-app-site-association (rewrite de next.config.ts).
// Sin identificadores en el entorno responde 404: oculto hasta que se configure.
export const dynamic = "force-dynamic";

export function GET() {
  const datos = aasa(configDesdeEntorno(process.env));
  if (!datos) return new Response("Not Found", { status: 404 });
  return Response.json(datos);
}
