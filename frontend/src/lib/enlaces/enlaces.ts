// Enlaces universales (iOS) y enlaces de app (Android): dicen al sistema que un enlace de
// vennett.app debe abrir la app si está instalada. Oculto por diseño: sin los identificadores en
// el entorno de despliegue, las rutas responden 404 y no cambia nada en la web.

export type ConfigEnlaces = {
  appleTeamId?: string;
  iosBundleId?: string;
  androidPackage?: string;
  androidSha256?: string;
};

// Rutas de la app nativa que deben abrirse dentro de la app (lo que no está aquí sigue en la web).
const RUTAS_APP = [
  "/liga", "/liga/*", "/ficha/*", "/mias", "/mias/*", "/privadas", "/privadas/*",
  "/crear", "/crear/*", "/avisos", "/avisos/*", "/cuenta", "/cuenta/*",
];

export function configDesdeEntorno(env: Record<string, string | undefined>): ConfigEnlaces {
  return {
    appleTeamId: env.APPLE_TEAM_ID?.trim() || undefined,
    iosBundleId: env.IOS_BUNDLE_ID?.trim() || undefined,
    androidPackage: env.ANDROID_PACKAGE?.trim() || undefined,
    androidSha256: env.ANDROID_SHA256?.trim() || undefined,
  };
}

/** Archivo `apple-app-site-association`; `null` mientras falte el Team ID o el bundle. */
export function aasa(config: ConfigEnlaces): object | null {
  if (!config.appleTeamId || !config.iosBundleId) return null;
  return {
    applinks: {
      details: [{
        appIDs: [`${config.appleTeamId}.${config.iosBundleId}`],
        components: RUTAS_APP.map((ruta) => ({ "/": ruta })),
      }],
    },
  };
}

/** Archivo `assetlinks.json`; `null` mientras falte el paquete o la huella SHA-256. */
export function assetlinks(config: ConfigEnlaces): object[] | null {
  if (!config.androidPackage || !config.androidSha256) return null;
  const huellas = config.androidSha256.split(",").map((h) => h.trim()).filter(Boolean);
  return [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: config.androidPackage,
      sha256_cert_fingerprints: huellas,
    },
  }];
}
