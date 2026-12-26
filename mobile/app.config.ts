import type { ExpoConfig } from "expo/config";
import paquete from "./package.json";

// La versión de marketing sale de package.json y se sube a mano. El número de compilación
// (buildNumber en iOS, versionCode en Android) lo sube EAS solo, ver eas.json.
const IDENTIFICADOR = "app.vennett";
const FONDO = "#000000";
const GRUPO_APP = "group.app.vennett";

const config: ExpoConfig = {
  name: "Vennett",
  slug: "vennett",
  scheme: "vennett",
  version: paquete.version,
  orientation: "default",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  ios: {
    bundleIdentifier: IDENTIFICADOR,
    supportsTablet: true,
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
    // Sign in with Apple: la App Store lo exige si la app ofrece otro acceso con terceros (Google).
    usesAppleSignIn: true,
    // Mismo grupo para la app y su widget (targets/widget): ahí se guarda la instantánea.
    entitlements: { "com.apple.security.application-groups": [GRUPO_APP] },
    // Lo mismo que el formulario de App Privacy ya publicado: 10 tipos vinculados,
    // sin rastreo. 1C8F.1 porque la app comparte UserDefaults con su widget (App Group).
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyCollectedDataTypes: [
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
      ].map((tipo) => ({
        NSPrivacyCollectedDataType: tipo,
        NSPrivacyCollectedDataTypeLinked: true,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: [
          tipo === "NSPrivacyCollectedDataTypeOtherDataTypes"
            ? "NSPrivacyCollectedDataTypePurposeAnalytics"
            : "NSPrivacyCollectedDataTypePurposeAppFunctionality",
        ],
      })),
      NSPrivacyAccessedAPITypes: [
        {
          NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryUserDefaults",
          NSPrivacyAccessedAPITypeReasons: ["CA92.1", "1C8F.1"],
        },
        {
          NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp",
          NSPrivacyAccessedAPITypeReasons: ["C617.1"],
        },
        {
          NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategorySystemBootTime",
          NSPrivacyAccessedAPITypeReasons: ["35F9.1"],
        },
      ],
    },
  },
  android: {
    package: IDENTIFICADOR,
    ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
    // Marca al 46 % del lienzo (assets/adaptive-icon.png) sobre el mismo fondo claro que la maqueta.
    adaptiveIcon: { foregroundImage: "./assets/adaptive-icon.png", backgroundColor: "#F0F6F6" },
    // Sin permisos de depuración ni almacenamiento externo: solo se escribe en caché propia para compartir.
    blockedPermissions: [
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
  },
  plugins: [
    "expo-router",
    "expo-apple-authentication",
    "@bacons/apple-targets",
    "./plugins/withVennettWidgetsAndroid.js",
    "expo-localization",
    "expo-document-picker",
    ["expo-secure-store", { faceIDPermission: false }],
    "expo-sqlite",
    "expo-status-bar",
    "expo-web-browser",
    ["expo-splash-screen", { image: "./assets/splash-icon.png", imageWidth: 120, backgroundColor: "#F5F6F4", dark: { backgroundColor: FONDO } }],
  ],
  experiments: { typedRoutes: true },
  // Proyecto de EAS (manuellf/vennett): sin él la app no obtiene el token de los avisos push.
  extra: { eas: { projectId: "07d741a9-e2c4-4c3b-a349-b07d3f751abf" } },
};

export default config;
