import { describe, expect, it } from "vitest";
import { aasa, assetlinks, configDesdeEntorno } from "./enlaces";

const completa = {
  appleTeamId: "ABCD123EFG",
  iosBundleId: "app.vennett",
  androidPackage: "app.vennett",
  androidSha256: "AA:BB:CC, DD:EE:FF",
};

describe("enlaces universales oculto hasta tener los identificadores", () => {
  it("sin Team ID o bundle no hay archivo de Apple", () => {
    expect(aasa({})).toBeNull();
    expect(aasa({ appleTeamId: "ABCD123EFG" })).toBeNull();
    expect(aasa({ iosBundleId: "app.vennett" })).toBeNull();
  });

  it("con Team ID y bundle, el archivo de Apple lista el app ID y las rutas", () => {
    const datos = aasa(completa) as { applinks: { details: { appIDs: string[]; components: { "/": string }[] }[] } };
    expect(datos.applinks.details[0].appIDs).toEqual(["ABCD123EFG.app.vennett"]);
    expect(datos.applinks.details[0].components).toContainEqual({ "/": "/ficha/*" });
    expect(datos.applinks.details[0].components).toContainEqual({ "/": "/mias" });
  });

  it("sin paquete o sin huella no hay assetlinks", () => {
    expect(assetlinks({ androidPackage: "app.vennett" })).toBeNull();
    expect(assetlinks({ androidSha256: "AA:BB" })).toBeNull();
  });

  it("con paquete y huellas, assetlinks lista cada huella por separado", () => {
    const datos = assetlinks(completa) as { target: { package_name: string; sha256_cert_fingerprints: string[] } }[];
    expect(datos[0].target.package_name).toBe("app.vennett");
    expect(datos[0].target.sha256_cert_fingerprints).toEqual(["AA:BB:CC", "DD:EE:FF"]);
  });

  it("lee la configuración del entorno y descarta valores vacíos", () => {
    const config = configDesdeEntorno({ APPLE_TEAM_ID: " ABCD123EFG ", IOS_BUNDLE_ID: "", ANDROID_PACKAGE: undefined });
    expect(config.appleTeamId).toBe("ABCD123EFG");
    expect(config.iosBundleId).toBeUndefined();
    expect(config.androidPackage).toBeUndefined();
  });

  it("la dirección de recuperar el acceso queda fuera de lo que abre la app instalada", () => {
    const datos = aasa(completa) as { applinks: { details: { components: { "/": string }[] }[] } };
    const ruta = "/recuperar-acceso";
    for (const componente of datos.applinks.details[0].components) {
      const patron = componente["/"];
      const prefijo = patron.endsWith("/*") ? patron.slice(0, -1) : null;
      expect(prefijo ? ruta.startsWith(prefijo) : patron === ruta).toBe(false);
    }
  });
});
