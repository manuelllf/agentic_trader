import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet, type JWTPayload } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { sujetoDe, verificarTokenOAuth } from "./sesion";

const EMISOR = "https://proyecto.supabase.co/auth/v1";

let privada: CryptoKey;
let ajena: CryptoKey;
let claves: ReturnType<typeof createLocalJWKSet>;

async function firmar(claims: JWTPayload, { clave = privada, emisor = EMISOR, audiencia = "authenticated", exp = "10m" } = {}) {
  return new SignJWT({ role: "authenticated", client_id: "cliente-1", ...claims })
    .setProtectedHeader({ alg: "ES256", kid: "k1" })
    .setSubject("11111111-1111-1111-1111-111111111111")
    .setIssuer(emisor)
    .setAudience(audiencia)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(clave);
}

beforeAll(async () => {
  const par = await generateKeyPair("ES256");
  privada = par.privateKey;
  ajena = (await generateKeyPair("ES256")).privateKey;
  claves = createLocalJWKSet({ keys: [{ ...(await exportJWK(par.publicKey)), kid: "k1", alg: "ES256", use: "sig" }] });
});

const verificar = (token: string | undefined) => verificarTokenOAuth(token, { emisor: EMISOR, claves });

describe("token del MCP personal", () => {
  it("acepta un token de cliente OAuth y expone el titular", async () => {
    const info = await verificar(await firmar({ scope: "openid profile" }));
    expect(info?.clientId).toBe("cliente-1");
    expect(info?.scopes).toEqual(["openid", "profile"]);
    expect(sujetoDe(info)).toBe("11111111-1111-1111-1111-111111111111");
  });

  it("rechaza la sesión del navegador, que no lleva client_id", async () => {
    expect(await verificar(await firmar({ client_id: undefined }))).toBeUndefined();
  });

  it("rechaza firma ajena, emisor o audiencia distintos y tokens caducados", async () => {
    expect(await verificar(await firmar({}, { clave: ajena }))).toBeUndefined();
    expect(await verificar(await firmar({}, { emisor: "https://otro.supabase.co/auth/v1" }))).toBeUndefined();
    expect(await verificar(await firmar({}, { audiencia: "otra" }))).toBeUndefined();
    expect(await verificar(await firmar({}, { exp: "-1m" }))).toBeUndefined();
  });

  it("rechaza roles que no son authenticated y valores vacíos", async () => {
    expect(await verificar(await firmar({ role: "anon" }))).toBeUndefined();
    expect(await verificar(undefined)).toBeUndefined();
    expect(await verificar("no.es.un.jwt")).toBeUndefined();
    expect(await verificarTokenOAuth("x", { emisor: null })).toBeUndefined();
  });
});
