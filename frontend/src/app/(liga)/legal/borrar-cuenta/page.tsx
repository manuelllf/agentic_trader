import { PlantillaLegal } from "../PlantillaLegal";
import { getLocale, getTranslations } from "next-intl/server";
import { metadataCompartir } from "@/lib/sitio";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({ titulo: `${t("legal_delete_short")} · Vennett`, descripcion: t("meta_legal_borrar_descripcion"), idioma, ruta: "/legal/borrar-cuenta" });
}

// Página pública para pedir el borrado de la cuenta sin tener la app (requisito de Google Play).
// Enlazada desde el pie de la portada y desde la sección Legal de la cuenta.
export default async function BorrarCuenta() {
  const t = await getTranslations();
  return (
    <PlantillaLegal
      titulo={t("legal_delete_title")}
      tituloCorto={t("legal_delete_short")}
      actual="borrar"
      resumen={[t("legal_delete_summary_1"), t("legal_delete_summary_2"), t("legal_delete_summary_3")]}
    >
      <h2>{t("legal_delete_steps_title")}</h2>
      <ol>
        <li>{t("legal_delete_step_1")}</li>
        <li>{t("legal_delete_step_2")}</li>
        <li>{t("legal_delete_step_3", { palabra: t("account_palabra_baja") })}</li>
      </ol>

      <h2>{t("legal_delete_no_access_title")}</h2>
      <p>{t("legal_delete_no_access_text")}</p>

      <h2>{t("legal_delete_erased_title")}</h2>
      <p>{t("legal_delete_erased_text")}</p>

      <h2>{t("legal_delete_kept_title")}</h2>
      <ul>
        <li>{t("legal_privacy_retention_purchases")}</li>
        <li>{t("legal_privacy_retention_strategies")}</li>
        <li>{t("legal_privacy_retention_reports")}</li>
        <li>{t("legal_privacy_retention_backups")}</li>
        <li>{t("legal_privacy_retention_logs")}</li>
      </ul>
      <p>{t("legal_delete_subscription")}</p>
    </PlantillaLegal>
  );
}
