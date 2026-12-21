import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const traducir = Object.assign((clave: string) => clave, { rich: (clave: string) => clave });

vi.mock("next-intl/server", () => ({
  getTranslations: async () => traducir,
  getLocale: async () => "es",
}));
vi.mock("./PlantillaLegal", () => ({
  PlantillaLegal: ({ children, resumen }: { children: React.ReactNode; resumen?: string[] }) => (
    <main><section>{resumen?.join(" ")}</section>{children}</main>
  ),
}));
vi.mock("@/lib/sitio", () => ({ metadataCompartir: (x: unknown) => x }));
vi.mock("./datos", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Contacto: () => <a href="mailto:legal@vennett.app">legal@vennett.app</a>,
}));
vi.mock("@/components/Enlace", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import es from "@vennett/textos/messages/es/legal.json";
import en from "@vennett/textos/messages/en/legal.json";
import { FECHA_LEGAL, VERSION_LEGAL } from "./datos";
import Aviso from "./aviso/page";
import Privacidad from "./privacidad/page";
import Terminos from "./terminos/page";

it("publica la versión 7 con los datos, el proveedor, el correo y la revocación de asistentes", async () => {
  const html = renderToStaticMarkup(await Privacidad());
  for (const clave of [
    "legal_privacy_assistants_title", "legal_privacy_assistants_intro",
    "legal_privacy_assistants_data", "legal_privacy_assistants_email",
    "legal_privacy_assistants_provider", "legal_privacy_assistants_control",
    "legal_privacy_assistants_basis", "legal_privacy_assistant_connections",
    "legal_privacy_assistant_connections_data", "legal_privacy_summary_6",
  ]) {
    expect(html).toContain(clave);
  }
  expect(VERSION_LEGAL).toBe("7");
  expect(FECHA_LEGAL).toBe("2026-12-21");
});

it("explica el correo, el proveedor internacional y la hora de gracia en los dos idiomas", () => {
  expect(es.legal_privacy_assistants_email).toContain("token");
  expect(es.legal_privacy_assistants_provider).toContain("Espacio Económico Europeo");
  expect(es.legal_privacy_assistants_control).toContain("1 hora");
  expect(es.legal_privacy_summaries_data).toContain("inicio de la jornada");
  expect(es.legal_privacy_profile_data).toContain("otras personas usuarias");
  expect(en.legal_privacy_assistants_email).toContain("token");
  expect(en.legal_privacy_assistants_provider).toContain("European Economic Area");
  expect(en.legal_privacy_assistants_control).toContain("1 hour");
  expect(en.legal_privacy_summaries_data).toContain("start of the round");
  expect(en.legal_privacy_profile_data).toContain("other users");
});

it("explica el origen del alta, su base y la oposición en los dos idiomas", async () => {
  const html = renderToStaticMarkup(await Privacidad());
  for (const clave of [
    "legal_privacy_origin", "legal_privacy_origin_data", "legal_privacy_origin_basis",
  ]) {
    expect(html).toContain(clave);
  }
  expect(es.legal_privacy_origin_data).toContain("utm_source");
  expect(es.legal_privacy_origin_data).toContain("No se guarda en tu navegador");
  expect(es.legal_privacy_origin_data).toContain("Se borra con tu cuenta");
  expect(es.legal_privacy_origin_data).toContain("legal@vennett.app");
  expect(es.legal_privacy_origin_basis).toContain("interés legítimo");
  expect(es.legal_privacy_summary_2).toContain("origen de las cuentas nuevas");
  expect(en.legal_privacy_origin_data).toContain("utm_source");
  expect(en.legal_privacy_origin_data).toContain("not stored in your browser");
  expect(en.legal_privacy_origin_data).toContain("deleted with your account");
  expect(en.legal_privacy_origin_data).toContain("legal@vennett.app");
  expect(en.legal_privacy_origin_basis).toContain("legitimate interest");
  expect(en.legal_privacy_summary_2).toContain("where new accounts come from");
  expect(es.legal_privacy_origin_data).not.toContain("próxima versión");
  expect(en.legal_privacy_origin_data).not.toContain("next app version");
  expect(en.legal_privacy_origin_data).not.toContain("sign up");
  expect(en.legal_cookies_avisos_preguntado_purpose).toContain("sign-up");
  expect(en.legal_cookies_avisos_pospuesto_purpose).toContain("sign-up");
  expect(en.legal_cookies_guia_purpose).toContain("first-time guide");
});

it("el aviso legal usa el nombre completo y términos y privacidad el corto", async () => {
  const aviso = renderToStaticMarkup(await Aviso());
  const privacidad = renderToStaticMarkup(await Privacidad());
  const terminos = renderToStaticMarkup(await Terminos());
  expect(aviso).toContain("Manuel Llao Freire");
  expect(privacidad).toContain("Manuel Llao");
  expect(privacidad).not.toContain("Freire");
  expect(terminos).toContain("Manuel Llao");
  expect(terminos).not.toContain("Freire");
});

it("incluye en privacidad y términos los avisos de servicio que ya envía el código", async () => {
  const privacidad = renderToStaticMarkup(await Privacidad());
  const terminos = renderToStaticMarkup(await Terminos());
  expect(privacidad).toContain("legal_privacy_summaries_data");
  expect(privacidad).toContain("legal_privacy_summaries_basis");
  expect(privacidad).toContain("legal_privacy_processor_correo");
  expect(terminos).toContain("legal_terms_assistants");
  expect(terminos).toContain("legal_terms_summaries");
});
