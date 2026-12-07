import { View, Text } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { BLOQUES, DOCUMENTOS_LEGALES, FECHA_LEGAL, RESUMEN, VERSION_LEGAL, type DocumentoLegal } from "../modelo/legal";
import { BloquesLegales, OtrosDocumentos, PaginaTexto, Parrafo, Titular, fechaLarga } from "./Texto";
import { useRouter } from "expo-router";

// Título largo de cada documento y el corto de la cabecera (como en la web).
const TITULO: Record<DocumentoLegal, { largo: string; corto: string }> = {
  aviso: { largo: "legal_notice_title", corto: "legal_notice_title" },
  privacidad: { largo: "legal_privacy_policy", corto: "legal_privacy_title" },
  terminos: { largo: "legal_terms_title", corto: "legal_terms_short" },
  cookies: { largo: "legal_cookies_policy", corto: "legal_cookies_title" },
};

/** Lista de los documentos legales (desde Cuenta). */
export function PantallaLegalIndice() {
  const t = useTranslations();
  const router = useRouter();
  return (
    <PaginaTexto titulo={t("account_legal")}>
      <Lista>
        {DOCUMENTOS_LEGALES.map((d) => (
          <Fila key={d.clave} titulo={t(d.titulo)} final={<Chevron />} alPulsar={() => router.push(`/paginas/legal/${d.clave}`)} />
        ))}
      </Lista>
    </PaginaTexto>
  );
}

/** Un documento legal con su resumen al principio y la lista de los demás al final. */
export function PantallaLegalDoc({ doc }: { doc: DocumentoLegal }) {
  const t = useTranslations();
  const idioma = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const resumen = RESUMEN[doc];
  return (
    <PaginaTexto titulo={t(TITULO[doc].corto)}>
      <Titular>{t(TITULO[doc].largo)}</Titular>
      <Parrafo>{t("legal_last_updated", { date: fechaLarga(FECHA_LEGAL, idioma), version: VERSION_LEGAL })}</Parrafo>
      {resumen.length > 0 ? (
        <View style={{ backgroundColor: color.surface, borderRadius: medidas.radiusCard, padding: 16, gap: 8 }} accessibilityLabel={t("legal_summary_aria")}>
          <Text style={{ color: color.ink, fontSize: 16, fontWeight: "700" }}>{t("legal_summary_heading")}</Text>
          {resumen.map((clave) => (
            <Text key={clave} style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 21 }}>• {t(clave)}</Text>
          ))}
        </View>
      ) : null}
      <BloquesLegales bloques={BLOQUES[doc]} />
      <OtrosDocumentos actual={doc} documentos={DOCUMENTOS_LEGALES} />
    </PaginaTexto>
  );
}
