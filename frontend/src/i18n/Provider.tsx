"use client";

import { NextIntlClientProvider, useMessages, type AbstractIntlMessages } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { LOCALE_CHANGED, LOCALE_COOKIE, normalizeLocale, idiomaAlEntrar, idiomaDeRuta,
  deviceLocale, paginaPublicaIdioma, readCookie, VISITOR_COOKIE, type Locale } from "./locale";
import { esRutaTraducible, quitarIdioma, rutaEnIdioma } from "./rutas";
import { cargarDocumento } from "./documento";

type Account = { id: string; locale: Locale | null };
type LanguageContext = {
  locale: Locale;
  changing: boolean;
  failure: boolean;
  selectLocale: (locale: Locale) => Promise<void>;
  setAccount: (account: Account | null) => void;
};
const Context = createContext<LanguageContext | null>(null);

function saveCookies(locale: Locale, visitor: boolean) {
  const security = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${security}`;
  if (visitor) document.cookie = `${VISITOR_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${security}`;
}

function writeLocale(locale: Locale, visitor = false) {
  saveCookies(locale, visitor);
  document.documentElement.lang = locale;
  navigator.serviceWorker?.controller?.postMessage({ type: "VENNETT_LOCALE", locale });
}

// Una vez en la cuenta, la elección hecha en la portada ya no manda: se borra.
function clearVisitorLocale() {
  const security = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${VISITOR_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${security}`;
}

/** En estas páginas el idioma lo fija la URL: cambiarlo en cliente dejaría la mitad de los textos en el otro. */
function idiomaFijadoPorUrl(ruta: string): boolean {
  return idiomaDeRuta(ruta) !== null || paginaPublicaIdioma(ruta);
}

export function LanguageProvider({ locale: initialLocale, messages: initialMessages, children }: {
  locale: Locale; messages: AbstractIntlMessages; children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [locale, setLocale] = useState(initialLocale);
  const [messages, setMessages] = useState(initialMessages);
  const [localeServidor, setLocaleServidor] = useState(initialLocale);
  const [loading, setLoading] = useState(false);
  const [pending, transition] = useTransition();
  const [failure, setFailure] = useState(false);
  const account = useRef<Account | null>(null);
  // Idioma que quiere quien tiene la sesión: manda en la app, no en las páginas con idioma fijo.
  const idiomaCuenta = useRef<Locale | null>(null);
  const defaultLocale = useRef(initialLocale);
  const visibleLocale = useRef(initialLocale);
  const revision = useRef(0);
  // Solo guarda catálogos completos descargados del endpoint; `initialMessages` es únicamente el ámbito raíz.
  const catalogs = useRef(new Map<Locale, AbstractIntlMessages>());

  // Pasar de `/liga` a `/en/liga` no remonta el proveedor: si el servidor cambia de idioma, se sigue su idioma.
  // Se ajusta durante el render (patrón de React), así que no hay un frame con el idioma anterior.
  if (localeServidor !== initialLocale) {
    setLocaleServidor(initialLocale);
    setLocale(initialLocale);
  }
  // Mientras el idioma visible es el del servidor, mandan sus mensajes; si no, el catálogo elegido.
  const mensajes = locale === initialLocale ? initialMessages : messages;

  useEffect(() => {
    defaultLocale.current = initialLocale;
  }, [initialLocale]);

  useEffect(() => {
    visibleLocale.current = locale;
  }, [locale]);

  // Solo la elección del usuario se guarda en cookies; el idioma del dispositivo es un punto de partida.
  const applyLocale = useCallback(async (next: Locale, { visitor, persist }: { visitor: boolean; persist: boolean }) => {
    const ticket = ++revision.current;
    setLoading(true);
    setFailure(false);
    try {
      let catalog = catalogs.current.get(next);
      if (!catalog) {
        const response = await fetch(`/api/i18n/catalog/${next}`, { cache: "force-cache" });
        if (!response.ok) throw new Error("Language catalog unavailable");
        catalog = await response.json() as AbstractIntlMessages;
        catalogs.current.set(next, catalog);
      }
      if (ticket !== revision.current) return;
      if (persist) writeLocale(next, visitor);
      visibleLocale.current = next;
      setMessages(catalog);
      setLocale(next);
      const { refrescarPresentacion } = await import("@/lib/liga/cache");
      if (ticket !== revision.current) return;
      refrescarPresentacion();
      window.dispatchEvent(new CustomEvent(LOCALE_CHANGED, { detail: { locale: next } }));
      transition(() => router.refresh());
    } catch {
      if (ticket === revision.current) setFailure(true);
    } finally {
      if (ticket === revision.current) setLoading(false);
    }
  }, [router]);

  // Con sesión, la elección va al perfil: una anterior de la portada ya no vale.
  const saveInAccount = useCallback(async (next: Locale) => {
    if (!account.current) return;
    clearVisitorLocale();
    if (normalizeLocale(readCookie(LOCALE_COOKIE, document.cookie)) !== next) return;
    const owner = account.current.id;
    const { guardarIdioma } = await import("@/lib/liga/api");
    const result = await guardarIdioma(next, owner);
    if (account.current?.id !== owner) return;
    // Si falla, la elección se conserva en el dispositivo y se reintenta en la próxima carga.
    if (typeof result === "string") { saveCookies(next, true); setFailure(true); return; }
    account.current = { id: owner, locale: next };
  }, []);

  const selectLocale = useCallback(async (next: Locale) => {
    const { pathname, search, hash } = window.location;
    if (account.current) idiomaCuenta.current = next;
    if (!esRutaTraducible(pathname)) {
      await applyLocale(next, { visitor: account.current === null, persist: true });
      await saveInAccount(next);
      return;
    }
    // Next trata `/` y `/en` como una sola página y al navegar mezcla sus datos: la otra se carga entera.
    saveCookies(next, account.current === null);
    setLoading(true);
    try {
      await saveInAccount(next);
    } finally {
      setLoading(false);
      cargarDocumento(`${rutaEnIdioma(pathname, next)}${search}${hash}`);
    }
  }, [applyLocale, saveInAccount]);

  const setAccount = useCallback((next: Account | null) => {
    const previous = account.current;
    if (previous?.id === next?.id) return;
    account.current = next;
    idiomaCuenta.current = null;
    // Al salir de la cuenta, el idioma se queda: es la preferencia del usuario.
    if (!next) return;
    const elegido = normalizeLocale(readCookie(VISITOR_COOKIE, document.cookie));
    const decision = idiomaAlEntrar({ elegido, perfil: next.locale, actual: visibleLocale.current });
    if (elegido ?? next.locale) idiomaCuenta.current = decision.idioma;
    if (idiomaFijadoPorUrl(window.location.pathname)) {
      if (idiomaCuenta.current) saveCookies(idiomaCuenta.current, false);
    } else if (decision.idioma !== visibleLocale.current) {
      void applyLocale(decision.idioma, { visitor: false, persist: true });
    }
    if (!decision.guardar) {
      if (decision.limpiar) clearVisitorLocale();
      return;
    }
    const owner = next.id;
    void import("@/lib/liga/api").then(async ({ guardarIdioma }) => {
      const result = await guardarIdioma(decision.idioma, owner);
      if (account.current?.id !== owner) return;
      if (typeof result === "string") { setFailure(true); return; }
      account.current = { id: owner, locale: decision.idioma };
      clearVisitorLocale();
    });
  }, [applyLocale]);

  // La entrada por el acceso en un idioma deja ese idioma en el dispositivo: la vuelta del correo lo encuentra igual.
  // Sin elección de visitante: no pisa lo guardado en la cuenta.
  useEffect(() => {
    const base = quitarIdioma(window.location.pathname);
    if (!["/entrar", "/registrar", "/recuperar"].includes(base)) return;
    if (normalizeLocale(readCookie(LOCALE_COOKIE, document.cookie))) return;
    saveCookies(idiomaDeRuta(window.location.pathname) ?? "es", false);
  }, []);

  // En las páginas públicas el idioma del dispositivo no cambia la página; cambiarlo aquí dejaría el texto en español con `lang="en"`.
  useEffect(() => {
    if (idiomaFijadoPorUrl(window.location.pathname)) return;
    if (account.current || normalizeLocale(readCookie(LOCALE_COOKIE, document.cookie))) return;
    const detected = deviceLocale(navigator.languages, navigator.language);
    if (detected !== defaultLocale.current) void applyLocale(detected, { visitor: false, persist: false });
  }, [applyLocale]);

  // Al pasar de una página con idioma fijo a la app, vuelve el idioma de la cuenta.
  useEffect(() => {
    const deseado = idiomaCuenta.current;
    if (!deseado || deseado === visibleLocale.current || idiomaFijadoPorUrl(window.location.pathname)) return;
    void applyLocale(deseado, { visitor: false, persist: true });
  }, [pathname, applyLocale]);

  useEffect(() => {
    document.documentElement.lang = locale;
    const send = () => navigator.serviceWorker?.controller?.postMessage({ type: "VENNETT_LOCALE", locale });
    send();
    navigator.serviceWorker?.addEventListener("controllerchange", send);
    return () => navigator.serviceWorker?.removeEventListener("controllerchange", send);
  }, [locale]);

  return <Context.Provider value={{ locale, changing: loading || pending, failure, selectLocale, setAccount }}>
    <NextIntlClientProvider locale={locale} messages={mensajes} timeZone="America/New_York">
      {children}
    </NextIntlClientProvider>
  </Context.Provider>;
}

// Catálogos completos por idioma: varios ámbitos en la misma navegación comparten la descarga.
const catalogosCompletos = new Map<Locale, Promise<AbstractIntlMessages>>();

function descargarCatalogo(locale: Locale): Promise<AbstractIntlMessages> {
  const enCurso = catalogosCompletos.get(locale);
  if (enCurso) return enCurso;
  const descarga = fetch(`/api/i18n/catalog/${locale}`, { cache: "force-cache" })
    .then(async (response) => {
      if (!response.ok) throw new Error("Language catalog unavailable");
      return response.json() as Promise<AbstractIntlMessages>;
    })
    .catch((error: unknown) => {
      catalogosCompletos.delete(locale);
      throw error;
    });
  catalogosCompletos.set(locale, descarga);
  return descarga;
}

export function AmbitoMensajesCliente({
  locale: localeServidor,
  messages: mensajesExtra,
  children,
}: {
  locale: Locale;
  messages: AbstractIntlMessages;
  children: React.ReactNode;
}) {
  const { locale } = useLanguage();
  const mensajesPadre = useMessages();
  const [descargado, setDescargado] = useState<{ locale: Locale; mensajes: AbstractIntlMessages } | null>(null);
  // Si el idioma visible venía ya puesto por el servidor, el padre puede traer solo el shell:
  // el ámbito llega en otro idioma y sin su catálogo completo se verían las claves crudas.
  const faltanClaves = locale !== localeServidor
    && Object.keys(mensajesExtra).some((clave) => !(clave in mensajesPadre));
  useEffect(() => {
    if (!faltanClaves) return;
    let vivo = true;
    descargarCatalogo(locale)
      .then((mensajes) => { if (vivo) setDescargado({ locale, mensajes }); })
      .catch(() => { if (vivo) setDescargado(null); });
    return () => { vivo = false; };
  }, [faltanClaves, locale]);
  const mensajes = useMemo(() => {
    if (locale === localeServidor) return { ...mensajesPadre, ...mensajesExtra };
    if (descargado?.locale === locale) return { ...mensajesPadre, ...descargado.mensajes };
    // Mientras llega el catálogo, el ámbito del servidor hace de relleno: nunca una clave cruda.
    if (faltanClaves) return { ...mensajesExtra, ...mensajesPadre };
    return mensajesPadre;
  }, [locale, localeServidor, mensajesPadre, mensajesExtra, descargado, faltanClaves]);
  return (
    <NextIntlClientProvider locale={locale} messages={mensajes} timeZone="America/New_York">
      {children}
    </NextIntlClientProvider>
  );
}

export function useLanguage() {
  const context = useContext(Context);
  if (!context) throw new Error("LanguageProvider is required");
  return context;
}
