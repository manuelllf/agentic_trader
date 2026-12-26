import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import config from "../../app.config";

// El manifiesto de privacidad tiene que decir lo mismo que el formulario ya
// publicado en App Store Connect: 10 tipos recogidos, ninguno para rastrear.
const TIPOS_ESPERADOS = [
  "NSPrivacyCollectedDataTypeEmailAddress",
  "NSPrivacyCollectedDataTypeName",
  "NSPrivacyCollectedDataTypeOtherUserContent",
  "NSPrivacyCollectedDataTypeUserID",
  "NSPrivacyCollectedDataTypeDeviceID",
  "NSPrivacyCollectedDataTypeProductInteraction",
  "NSPrivacyCollectedDataTypeCrashData",
  "NSPrivacyCollectedDataTypeOtherDiagnosticData",
  "NSPrivacyCollectedDataTypeOtherDataTypes",
  "NSPrivacyCollectedDataTypeOtherFinancialInfo",
];

describe("manifiesto de privacidad de la app", () => {
  it("declara exactamente los 10 tipos del formulario, vinculados y sin rastrear", () => {
    const manifiesto = config.ios?.privacyManifests;
    expect(manifiesto?.NSPrivacyTracking).toBe(false);
    expect(manifiesto?.NSPrivacyTrackingDomains ?? []).toEqual([]);
    const tipos = manifiesto?.NSPrivacyCollectedDataTypes ?? [];
    expect(tipos.map((t) => t.NSPrivacyCollectedDataType).sort()).toEqual(
      [...TIPOS_ESPERADOS].sort(),
    );
    expect(new Set(tipos.map((t) => t.NSPrivacyCollectedDataType)).size).toBe(tipos.length);
    for (const tipo of tipos) {
      expect(tipo.NSPrivacyCollectedDataTypeLinked).toBe(true);
      expect(tipo.NSPrivacyCollectedDataTypeTracking).toBe(false);
      expect(tipo.NSPrivacyCollectedDataTypePurposes.length).toBeGreaterThan(0);
    }
  });

  it("declara el motivo 1C8F.1 de UserDefaults para el grupo de la app", () => {
    const motivos = config.ios?.privacyManifests?.NSPrivacyAccessedAPITypes ?? [];
    const userDefaults = motivos.find(
      (m) => m.NSPrivacyAccessedAPIType === "NSPrivacyAccessedAPICategoryUserDefaults",
    );
    expect(userDefaults?.NSPrivacyAccessedAPITypeReasons).toContain("1C8F.1");
  });

  it("el widget lleva su propio manifiesto, solo con 1C8F.1 y sin datos recogidos", () => {
    const ruta = join(__dirname, "../../targets/widget/PrivacyInfo.xcprivacy");
    const plist = readFileSync(ruta, "utf8");
    const motivos = [...plist.matchAll(/<string>([0-9A-Z]+\.[0-9]+)<\/string>/g)].map((m) => m[1]);
    expect(motivos).toEqual(["1C8F.1"]);
    expect(plist).not.toContain("<string>NSPrivacyCollectedDataType");
    expect(plist).toContain("<key>NSPrivacyTracking</key>");
  });
});
