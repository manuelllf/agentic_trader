// Prueba pública de titularidad del conector MCP ante Glama; el token está pensado para publicarse.
export function GET() {
  return Response.json({
    $schema: "https://glama.ai/mcp/schemas/connector.json",
    claim: "glama_claim_D559EL5xCKTTn3DC_1lku8KmaOkreo9P",
  });
}
