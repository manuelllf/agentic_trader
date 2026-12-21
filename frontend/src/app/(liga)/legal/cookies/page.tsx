import Link from "@/components/Enlace";
import { PlantillaLegal } from "../PlantillaLegal";
import { getLocale, getTranslations } from "next-intl/server";
import { metadataCompartir } from "@/lib/sitio";
import inventarioCookies from "@vennett/textos/inventario-cookies.json";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({ titulo: `${t("legal_cookies_title")} · Vennett`, descripcion: t("meta_legal_cookies_descripcion"), idioma, ruta: "/legal/cookies" });
}

// Inventario compartido con la app (`packages/textos/inventario-cookies.json`): claves del navegador que escribe `frontend/src`.
// Si el código empieza a escribir una clave nueva, hay que añadir su fila al inventario y en `page.test.tsx` antes de desplegarlo.
const FILAS: { nombre: string; proposito: string; duracion: string; tipo?: string }[] = inventarioCookies;
export default async function Cookies() {
  const t = await getTranslations();
  return (
    <PlantillaLegal
      titulo={t("legal_cookies_policy")}
      tituloCorto={t("legal_cookies_title")}
      actual="cookies"
      resumen={[
        t("legal_cookies_summary_1"), t("legal_cookies_summary_2"), t("legal_cookies_summary_3"),
      ]}
    >
      <h2>{t("legal_cookies_browser_storage")}</h2>
      <div className="tabla"><table className="legal-tabla">
        <thead>
          <tr><th>{t("legal_cookies_table_name")}</th><th>{t("legal_cookies_table_purpose")}</th><th>{t("legal_cookies_table_duration")}</th></tr>
        </thead>
        <tbody>
          {FILAS.map((fila) => (
            <tr key={fila.nombre}>
              <td><code>{fila.nombre}</code>{fila.tipo ? ` (${t(fila.tipo as Parameters<typeof t>[0])})` : ""}</td>
              <td>{t(fila.proposito as Parameters<typeof t>[0])}</td>
              <td>{t(fila.duracion as Parameters<typeof t>[0])}</td>
            </tr>
          ))}
        </tbody>
      </table></div>

      <h2>{t("legal_cookies_if_changes")}</h2>
      <p>
        {t("legal_cookies_changes_text")}
      </p>
      <p>
        {t("legal_cookies_privacy_more")} <Link href="/legal/privacidad">{t("legal_privacy_policy")}</Link>.
      </p>
    </PlantillaLegal>
  );
}
