import { NextResponse } from "next/server";

// Recoge los avisos de la CSP en modo informe (report-uri y report-to) y los deja en el log del
// servidor, que es de donde se decide si ya se puede exigir la política completa.
const MAX_BYTES = 8192;

type Aviso = Record<string, unknown>;

/** Acepta el formato antiguo (`csp-report`) y el de la Reporting API (lista de `body`). */
export function extraerAvisos(cuerpo: unknown): Aviso[] {
  const lista = Array.isArray(cuerpo) ? cuerpo : [cuerpo];
  const avisos: Aviso[] = [];
  for (const item of lista) {
    if (!item || typeof item !== "object") continue;
    const crudo = item as Record<string, unknown>;
    const datos = (crudo["csp-report"] ?? crudo.body) as Aviso | undefined;
    if (!datos || typeof datos !== "object") continue;
    avisos.push({
      directiva: datos["effective-directive"] ?? datos.effectiveDirective ?? datos["violated-directive"] ?? datos.violatedDirective,
      bloqueado: datos["blocked-uri"] ?? datos.blockedURL,
      documento: datos["document-uri"] ?? datos.documentURL,
      fuente: datos["source-file"] ?? datos.sourceFile,
      linea: datos["line-number"] ?? datos.lineNumber,
    });
  }
  return avisos;
}

export async function POST(request: Request) {
  const texto = await request.text();
  if (texto.length <= MAX_BYTES) {
    try {
      for (const aviso of extraerAvisos(JSON.parse(texto))) {
        console.log(JSON.stringify({ evento: "csp_violacion", ...aviso }));
      }
    } catch {
      // Cuerpo que no es JSON: no hay nada que registrar.
    }
  }
  return new NextResponse(null, { status: 204 });
}
