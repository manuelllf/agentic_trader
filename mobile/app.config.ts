import type { ExpoConfig } from "expo/config";
import paquete from "./package.json";

// La versión de marketing sale de package.json y se sube a mano. El número de compilación
// (buildNumber en iOS, versionCode en Android) lo sube EAS solo, ver eas.json.
const IDENTIFICADOR = "app.vennett";
const FONDO = "#0E0F10";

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
  },
  android: {
    package: IDENTIFICADOR,
    adaptiveIcon: { foregroundImage: "./assets/adaptive-icon.png", backgroundColor: FONDO },
  },
  plugins: [
    "expo-router",
    "expo-localization",
    "expo-secure-store",
    "expo-sqlite",
    "expo-status-bar",
    "expo-web-browser",
    ["expo-splash-screen", { image: "./assets/splash-icon.png", imageWidth: 120, backgroundColor: "#FFFFFF", dark: { backgroundColor: FONDO } }],
  ],
  experiments: { typedRoutes: true },
};

export default config;
