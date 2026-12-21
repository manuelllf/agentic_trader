/**
 * Los textos legales, en el mismo orden y con las mismas claves que las páginas de la web.
 * Una parte es: una clave de texto (cadena), {b} en negrita, {t} texto literal, {c} un correo de contacto,
 * o {l} un enlace a otro documento legal.
 */
import inventarioCookies from "@vennett/textos/inventario-cookies.json";
export type Parte = string | { b: string } | { t: string } | { c: "info" | "legal" | "abuso" | "general" } | { l: DocumentoLegal };
export type Linea = Parte[];
export type Bloque =
  | { h2: string }
  | { p: Linea }
  | { ul: Linea[] }
  | { tabla: { cab: string[]; filas: Linea[][] } };

export type DocumentoLegal = "aviso" | "privacidad" | "terminos" | "cookies";

/** Los documentos que se ven en la app (el de las bases del premio queda fuera). */
export const DOCUMENTOS_LEGALES: { clave: DocumentoLegal; titulo: string }[] = [
  { clave: "aviso", titulo: "legal_notice_title" },
  { clave: "privacidad", titulo: "legal_privacy_title" },
  { clave: "terminos", titulo: "legal_terms_short" },
  { clave: "cookies", titulo: "legal_cookies_title" },
];

/** Titular y versión de los textos legales (la misma fuente que la web). */
export const TITULAR = {
  nombre: "Manuel Llao",
  nombreLegal: "Manuel Llao Freire",
  nif: "32735627A" as string | null,
  domicilio: "Calle Luis de Requesens, 4" as string | null,
};

export const VERSION_LEGAL = "7";
export const FECHA_LEGAL = "2026-12-17";

export const RESUMEN: Record<DocumentoLegal, string[]> = {
  aviso: [],
  terminos: ["legal_terms_summary_1", "legal_terms_summary_2", "legal_terms_summary_3"],
  privacidad: ["legal_privacy_summary_1", "legal_privacy_summary_2", "legal_privacy_summary_3", "legal_privacy_summary_4", "legal_privacy_summary_5", "legal_privacy_summary_6"],
  cookies: ["legal_cookies_summary_1", "legal_cookies_summary_2", "legal_cookies_summary_3"],
};

const aviso: Bloque[] = [
  { h2: "legal_notice_owner" },
  { ul: [
    [{ b: "legal_notice_name" }, ": ", { t: TITULAR.nombreLegal }],
    [{ b: "legal_notice_location" }, ": ", "legal_holder_location"],
    ...(TITULAR.nif ? [[{ b: "legal_notice_nif" }, ": ", { t: TITULAR.nif }] as Linea] : []),
    ...(TITULAR.domicilio ? [[{ b: "legal_notice_address" }, ": ", { t: TITULAR.domicilio }] as Linea] : []),
    [{ b: "legal_contact_label" }, ": ", { c: "info" }],
  ] },
  { p: ["legal_notice_service_description"] },
  { h2: "legal_notice_intellectual_property" },
  { p: ["legal_notice_ip_text", " ", { l: "terminos" }, "."] },
  { h2: "legal_notice_more_info" },
  { p: [{ l: "terminos" }, ", ", { l: "privacidad" }, " y ", { l: "cookies" }, ". ", "legal_applicable_law", ": ", "legal_spain_feminine", "."] },
];

const terminos: Bloque[] = [
  { h2: "legal_terms_what_is_vennett" },
  { p: [{ b: "legal_terms_paper_platform" }] },
  { p: [{ b: "legal_terms_no_advice" }] },
  { p: ["legal_terms_blog"] },
  { p: ["legal_terms_summaries"] },
  { h2: "legal_terms_provider" },
  { p: [{ t: TITULAR.nombre }, " (", "legal_holder_location", "). ", "legal_contact_label", ": ", { c: "general" }, ". ", "legal_terms_more_details", " ", { l: "aviso" }, "."] },
  { h2: "legal_terms_your_account" },
  { ul: [
    ["legal_terms_account_age", " ", { l: "privacidad" }, "."],
    ["legal_terms_password", " ", "legal_account_link", "."],
    ["legal_terms_delete_account"],
  ] },
  { h2: "legal_terms_publishing" },
  { ul: [
    ["legal_terms_public_content"],
    ["legal_terms_display_content"],
    ["legal_terms_no_personal_data"],
    ["legal_terms_report", " ", { c: "abuso" }, "."],
  ] },
  { h2: "legal_terms_ai" },
  { p: ["legal_terms_ai_text", " ", { l: "privacidad" }, "."] },
  { p: ["legal_terms_assistants"] },
  { h2: "legal_terms_credits_pro" },
  { ul: [[{ b: "legal_terms_credits" }]] },
  { p: ["legal_terms_past_payments", " ", { c: "general" }] },
  { h2: "legal_terms_acceptable_use" },
  { p: ["legal_terms_acceptable_use_text"] },
  { h2: "legal_terms_availability" },
  { p: ["legal_terms_availability_text"] },
  { h2: "legal_terms_changes_law" },
  { p: ["legal_terms_changes_law_text"] },
];

const privacidad: Bloque[] = [
  { h2: "legal_privacy_controller" },
  { p: [{ t: TITULAR.nombre }, " (", "legal_holder_location", "). ", "legal_contact_label", ": ", { c: "legal" }, ". ", "legal_privacy_more_details", " ", { l: "aviso" }, "."] },
  { h2: "legal_privacy_data_title" },
  { ul: [
    [{ b: "legal_privacy_account" }, ": ", "legal_privacy_account_data"],
    [{ b: "legal_privacy_profile" }, ": ", "legal_privacy_profile_data"],
    [{ b: "legal_privacy_origin" }, ": ", "legal_privacy_origin_data"],
    [{ b: "legal_privacy_created_content" }, ": ", "legal_privacy_created_content_data"],
    [{ b: "legal_privacy_account_visits" }, ": ", "legal_privacy_account_visits_data"],
    [{ b: "legal_privacy_credits_plan" }, ": ", "legal_privacy_credits_plan_data"],
    [{ b: "legal_privacy_purchases" }, ": ", "legal_privacy_purchases_data"],
    [{ b: "legal_privacy_ai_usage" }, ": ", "legal_privacy_ai_usage_data"],
    [{ b: "legal_privacy_assistant_connections" }, ": ", "legal_privacy_assistant_connections_data"],
    [{ b: "legal_privacy_reports_errors" }, ": ", "legal_privacy_reports_errors_data"],
    [{ b: "legal_privacy_records" }, ": ", "legal_privacy_records_data"],
    [{ b: "legal_privacy_newsletter" }, ": ", "legal_privacy_newsletter_data"],
    [{ b: "legal_privacy_summaries" }, ": ", "legal_privacy_summaries_data"],
    [{ b: "legal_privacy_antibot" }, ": ", "legal_privacy_antibot_data"],
    [{ b: "legal_privacy_web_measure" }, ": ", "legal_privacy_web_measure_data"],
  ] },
  { p: ["legal_privacy_not_collected"] },
  { h2: "legal_privacy_purpose_basis" },
  { ul: [
    [{ b: "legal_privacy_service" }, " (", "legal_gdpr_art_6_1_b", "): ", "legal_privacy_service_basis"],
    [{ b: "legal_privacy_payments" }, " (", "legal_gdpr_art_6_1_b", "): ", "legal_privacy_payments_basis"],
    [{ b: "legal_privacy_newsletter" }, " (", "legal_gdpr_art_6_1_a", "): ", "legal_privacy_newsletter_basis"],
    [{ b: "legal_privacy_summaries" }, " (", "legal_gdpr_art_6_1_b", "): ", "legal_privacy_summaries_basis"],
    [{ b: "legal_privacy_security" }, " (", "legal_gdpr_art_6_1_f", "): ", "legal_privacy_security_basis", " (", "legal_privacy_rights_ref", ")."],
    [{ b: "legal_privacy_web_measure" }, " (", "legal_gdpr_art_6_1_f", "): ", "legal_privacy_web_measure_basis"],
    [{ b: "legal_privacy_origin" }, " (", "legal_gdpr_art_6_1_f", "): ", "legal_privacy_origin_basis"],
    [{ b: "legal_privacy_ai_features" }, " (", "legal_gdpr_art_6_1_a", "): ", "legal_privacy_ai_basis"],
    [{ b: "legal_privacy_assistants_title" }, " (", "legal_gdpr_art_6_1_a", "): ", "legal_privacy_assistants_basis"],
    [{ b: "legal_privacy_legal_obligation" }, " (", "legal_gdpr_art_6_1_c", "): ", "legal_privacy_legal_basis"],
  ] },
  { h2: "legal_privacy_ai_transfers" },
  { p: ["legal_privacy_ai_optional"] },
  { ul: [["legal_privacy_ai_deepseek"], ["legal_privacy_ai_jev"], ["legal_privacy_ai_readings_moderation"]] },
  { p: ["legal_privacy_deepseek_transfer"] },
  { p: ["legal_privacy_automated_decisions"] },
  { h2: "legal_privacy_assistants_title" },
  { p: ["legal_privacy_assistants_intro"] },
  { ul: [
    ["legal_privacy_assistants_data"],
    ["legal_privacy_assistants_email"],
    ["legal_privacy_assistants_provider"],
    ["legal_privacy_assistants_control"],
  ] },
  { h2: "legal_privacy_processors" },
  { p: ["legal_privacy_processors_intro"] },
  { ul: [
    ["legal_privacy_processor_db"],
    ["legal_privacy_processor_app"],
    ["legal_privacy_processor_web"],
    ["legal_privacy_processor_correo"],
    ["legal_privacy_processor_turnstile"],
  ] },
  { p: ["legal_privacy_processor_lemon"] },
  { p: ["legal_privacy_transfers_outside_eu"] },
  { h2: "legal_privacy_retention" },
  { ul: [
    ["legal_privacy_retention_newsletter"],
    ["legal_privacy_retention_account"],
    ["legal_privacy_retention_purchases"],
    ["legal_privacy_retention_strategies"],
    ["legal_privacy_retention_reports"],
    ["legal_privacy_retention_logs"],
    ["legal_privacy_retention_backups"],
  ] },
  { h2: "legal_privacy_rights" },
  { p: ["legal_privacy_rights_intro", " ", "legal_account_link", "legal_privacy_rights_account_actions", " ", { c: "legal" }, ". ", "legal_privacy_rights_authority"] },
  { h2: "legal_privacy_security_minors" },
  { p: ["legal_privacy_security_minors_text"] },
  { h2: "legal_privacy_changes" },
  { p: ["legal_privacy_changes_text"] },
];

// La tabla describe el navegador de la web, como en la web: sale del inventario compartido.
const FILAS_COOKIES: Linea[][] = (inventarioCookies as { nombre: string; proposito: string; duracion: string; tipo?: string }[]).map((fila) => [
  fila.tipo ? [{ t: fila.nombre }, " (", fila.tipo, ")"] : [{ t: fila.nombre }],
  [fila.proposito],
  [fila.duracion],
]);

const cookies: Bloque[] = [
  { h2: "legal_cookies_browser_storage" },
  { tabla: {
    cab: ["legal_cookies_table_name", "legal_cookies_table_purpose", "legal_cookies_table_duration"],
    filas: FILAS_COOKIES,
  } },
  { h2: "legal_cookies_if_changes" },
  { p: ["legal_cookies_changes_text"] },
  { p: ["legal_cookies_privacy_more", " ", { l: "privacidad" }, "."] },
];

export const BLOQUES: Record<DocumentoLegal, Bloque[]> = { aviso, terminos, privacidad, cookies };
