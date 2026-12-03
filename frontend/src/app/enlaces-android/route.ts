import { assetlinks, configDesdeEntorno } from "@/lib/enlaces/enlaces";

// Se llega desde /.well-known/assetlinks.json (rewrite de next.config.ts).
// Sin paquete o huella en el entorno responde 404: oculto hasta que se configure.
export const dynamic = "force-dynamic";

export function GET() {
  const datos = assetlinks(configDesdeEntorno(process.env));
  if (!datos) return new Response("Not Found", { status: 404 });
  return Response.json(datos);
}
