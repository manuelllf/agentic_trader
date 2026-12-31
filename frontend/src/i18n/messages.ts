import type { AbstractIntlMessages } from "next-intl";
import type { Locale } from "./locale";

export const PUBLIC_DOMAINS = ["common", "landing", "auth", "league", "strategies", "builder",
  "app", "appBase", "appCuenta", "appFicha", "appMias", "appCrear", "appLiga",
  "privateLeagues", "account", "planes", "legal", "help", "blog", "criptico", "system", "meta", "learn", "editorial", "estrategias", "calculadoras", "activos", "pantallas", "asistentes", "seguimiento"] as const;

export const ADMIN_DOMAINS = ["admin", "blogAdmin", "alpha", "alphaOperations", "beta", "omega",
  "panelLiga", "panelPersonas", "panelContenido", "panelSistema", "panelOmega", "panelDatos", "panelAgente"] as const;

export const DOMAINS = [...PUBLIC_DOMAINS, ...ADMIN_DOMAINS] as const;

export type Domain = (typeof DOMAINS)[number];

export type ScopeSpec = {
  domains?: readonly Domain[];
  keys?: Partial<Record<Domain, readonly string[]>>;
  patterns?: Partial<Record<Domain, readonly RegExp[]>>;
};

const CUENTA_DOMAINS = [
  "account", "app", "appBase", "appCuenta", "appLiga", "auth", "league", "planes",
] as const satisfies readonly Domain[];

const CUENTA_KEYS = {
  legal: ["legal_notice_title", "legal_terms_short", "legal_privacy_title", "legal_cookies_title", "legal_delete_short"],
  editorial: ["about_title", "editorial_title"],
} as const satisfies Partial<Record<Domain, readonly string[]>>;

// Ámbitos de mensajes enviados al cliente: el layout raíz envía solo `shell` y cada sección añade el suyo.
export const MESSAGE_SCOPES = {
  all: { domains: DOMAINS },
  public: { domains: PUBLIC_DOMAINS },
  shell: {
    domains: ["common", "system"],
    keys: {
      account: [
        "account_entrar", "account_menu_aria", "account_sesion_de", "account_tu_cuenta",
        "account_badge_pro", "account_badge_pase", "account_panel_control", "account_salir",
      ],
      league: ["avisos_aria", "avisos_titulo"],
      planes: ["planes_titulo"],
    },
    patterns: {
      builder: [/^builder_style_[a-z0-9_]+_titulo$/],
    },
  },
  portada: {
    domains: ["landing", "blog"],
    keys: {
      builder: ["builder_regla_minimo", "builder_regla_maximo", "builder_regla_rango", "builder_yes"],
      criptico: ["cr_pistas", "cr_paso_dos", "cr_def", "cr_ind", "cr_mat", "cr_letra", "cr_pedir"],
    },
    patterns: {
      estrategias: [/^estr_regla_titulo_/, /^estr_peso_/],
      pantallas: [/^pantalla_(?:semi|per_bajo|top500)_(?:titulo|regla_corta)$/],
    },
  },
  estilo: {
    domains: [],
    keys: {
      builder: ["builder_regla_minimo", "builder_regla_maximo", "builder_regla_rango", "builder_yes"],
    },
    patterns: {
      landing: [/^portada_criba_/],
      estrategias: [/^estr_criba_/, /^estr_regla_titulo_/, /^estr_peso_/],
    },
  },
  // Blog y críptico leen en servidor solo su dominio: el catálogo entero es coste por render.
  blog: {
    domains: ["blog"], keys: { common: ["firma_articulo"] },
    patterns: { calculadoras: [/^calc_[a-z]+_h1$/], pantallas: [/^pantalla_(?!meta)[a-z0-9_]+_titulo$/] },
  },
  criptico: { domains: ["criptico"] },
  aprender: { domains: ["learn"] },
  calculadoras: { domains: ["calculadoras"] },
  activos: { domains: ["activos"] },
  pantallas: { domains: ["pantallas"] },
  auth: {
    domains: ["auth"],
    keys: { account: ["account_metodo_n", "account_metodo_hoy", "account_metodo_anadido"] },
  },
  avisosAlta: { domains: ["auth", "account"] },
  cuenta: { domains: CUENTA_DOMAINS, keys: CUENTA_KEYS },
  // La Liga monta la ficha en columna (escritorio): sus dominios van con los de la cuenta.
  liga: { domains: [...CUENTA_DOMAINS, "appCrear", "appFicha", "appMias", "builder", "strategies"], keys: CUENTA_KEYS },
  mias: {
    domains: [...CUENTA_DOMAINS, "appCrear", "appMias", "builder", "strategies", "seguimiento"],
    keys: { ...CUENTA_KEYS, appFicha: ["app_ficha_graf_lectura"], pantallas: ["pantalla_sin_dato"] },
    patterns: { pantallas: [/^pantalla_sector_/] },
  },
  crear: { domains: [...CUENTA_DOMAINS, "appCrear", "builder", "strategies"], keys: CUENTA_KEYS },
  ficha: { domains: ["app", "appCrear", "appFicha", "appLiga", "appMias", "builder", "league", "strategies"] },
  privadas: { domains: [...CUENTA_DOMAINS, "privateLeagues", "strategies"], keys: CUENTA_KEYS },
  muestrario: { domains: [...CUENTA_DOMAINS, "appFicha", "builder", "privateLeagues", "strategies"], keys: CUENTA_KEYS },
} as const satisfies Record<string, ScopeSpec>;

export type MessageScope = keyof typeof MESSAGE_SCOPES;

async function loadDomain(locale: Locale, domain: Domain): Promise<Record<string, string>> {
  // Ruta relativa y no el nombre del paquete: la importación dinámica por carpeta no encaja con "exports".
  const catalogModule = await import(`../../../packages/textos/messages/${locale}/${domain}.json`);
  return catalogModule.default as Record<string, string>;
}

// El catálogo no cambia en marcha: se fusiona una vez por proceso y se reutiliza en cada render.
const cacheMensajes = new Map<string, Promise<AbstractIntlMessages>>();

export function loadMessages(locale: Locale, scope: MessageScope = "all"): Promise<AbstractIntlMessages> {
  const clave = `${locale}:${scope}`;
  const guardado = cacheMensajes.get(clave);
  if (guardado) return guardado;
  // Si la carga falla se olvida la promesa: la siguiente llamada lo reintenta en vez de fallar siempre.
  const promesa = cargarMensajes(locale, scope).catch((error: unknown) => {
    if (cacheMensajes.get(clave) === promesa) cacheMensajes.delete(clave);
    throw error;
  });
  cacheMensajes.set(clave, promesa);
  return promesa;
}

async function cargarMensajes(locale: Locale, scope: MessageScope): Promise<AbstractIntlMessages> {
  const spec: ScopeSpec = MESSAGE_SCOPES[scope];
  const fullDomains = spec.domains ?? [];
  const extraDomains = new Set<Domain>([
    ...(Object.keys(spec.keys ?? {}) as Domain[]),
    ...(Object.keys(spec.patterns ?? {}) as Domain[]),
  ]);
  const allDomains = [...new Set<Domain>([...fullDomains, ...extraDomains])];
  const loaded = new Map<Domain, Record<string, string>>(
    await Promise.all(allDomains.map(async (domain) => [domain, await loadDomain(locale, domain)] as const)),
  );
  const merged: Record<string, string> = {};
  for (const domain of fullDomains) {
    const catalog = loaded.get(domain)!;
    for (const [key, value] of Object.entries(catalog)) {
      if (key in merged) throw new Error(`Duplicate i18n key: ${key}`);
      merged[key] = value;
    }
  }
  for (const [domain, keys] of Object.entries(spec.keys ?? {}) as [Domain, readonly string[]][]) {
    const catalog = loaded.get(domain)!;
    for (const key of keys) {
      if (!(key in catalog)) throw new Error(`Unknown i18n key ${key} in domain ${domain}`);
      merged[key] = catalog[key];
    }
  }
  for (const [domain, patterns] of Object.entries(spec.patterns ?? {}) as [Domain, readonly RegExp[]][]) {
    const catalog = loaded.get(domain)!;
    for (const [key, value] of Object.entries(catalog)) {
      if (patterns.some((pattern) => pattern.test(key))) merged[key] = value;
    }
  }
  return merged;
}
