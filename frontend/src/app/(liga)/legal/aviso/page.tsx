import Link from "@/components/Enlace";
import { PlantillaLegal } from "../PlantillaLegal";
import { Contacto, TITULAR } from "../datos";
import { getLocale, getTranslations } from "next-intl/server";
import { metadataCompartir } from "@/lib/sitio";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({ titulo: `${t("legal_notice_title")} · Vennett`, descripcion: t("meta_legal_aviso_descripcion"), idioma, ruta: "/legal/aviso" });
}

export default async function Aviso() {
  const t = await getTranslations();
  return (
    <PlantillaLegal titulo={t("legal_notice_title")} tituloCorto={t("legal_notice_title")} actual="aviso">
      <h2>{t("legal_notice_owner")}</h2>
      <ul>
        <li><b>{t("legal_notice_name")}</b>: {TITULAR.nombreLegal}</li>
        <li><b>{t("legal_notice_location")}</b>: {t("legal_holder_location")}</li>
        {TITULAR.nif !== null && <li><b>{t("legal_notice_nif")}</b>: {TITULAR.nif}</li>}
        {TITULAR.domicilio !== null && <li><b>{t("legal_notice_address")}</b>: {TITULAR.domicilio}</li>}
        <li><b>{t("legal_contact_label")}</b>: <Contacto uso="info" /></li>
      </ul>
      <p>
        {t("legal_notice_service_description")}
      </p>

      <h2>{t("legal_notice_intellectual_property")}</h2>
      <p>
        {t("legal_notice_ip_text")} <Link href="/legal/terminos">{t("legal_terms_short")}</Link>.
      </p>

      <h2>{t("legal_notice_more_info")}</h2>
      <p>
        <Link href="/legal/terminos">{t("legal_terms_title")}</Link>,{" "}
        <Link href="/legal/privacidad">{t("legal_privacy_policy")}</Link> y{" "}
        <Link href="/legal/cookies">{t("legal_cookies_policy")}</Link>. {t("legal_applicable_law")}: {t("legal_spain_feminine")}.
      </p>
    </PlantillaLegal>
  );
}
