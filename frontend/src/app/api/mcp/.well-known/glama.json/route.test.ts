import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("Glama claim", () => {
  it("devuelve el JSON público sin autenticación", async () => {
    const r = await GET(new Request("https://vennett.app/api/mcp/.well-known/glama.json"));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("application/json");
    await expect(r.json()).resolves.toEqual({
      $schema: "https://glama.ai/mcp/schemas/connector.json",
      claim: "glama_claim_D559EL5xCKTTn3DC_1lku8KmaOkreo9P",
    });
  });
});
