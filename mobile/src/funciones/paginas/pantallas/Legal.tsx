import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Chevron } from "@/compartido/ui/Fila";
import { BLOQUES, DOCUMENTOS_LEGALES, FECHA_LEGAL, RESUMEN, VERSION_LEGAL, type DocumentoLegal } from "../modelo/legal";
import { BloquesLegales, FilaPlana, OtrosDocumentos, PaginaTexto, Parrafo, Titular, fechaLarga } from "./Texto";

// Título largo de cada documento y el corto de la cabecera (como en la web).
const TITULO: Record<DocumentoLegal, { largo: string; corto: string }> = {
  aviso: { largo: "legal_notice_title", corto: "legal_notice_title" },
  privacidad: { largo: "legal_privacy_policy", corto: "legal_privacy_title" },
  terminos: { largo: "legal_terms_title", corto: "legal_terms_short" },
  cookies: { largo: "legal_cookies_policy", corto: "legal_cookies_title" },
};

/** Lista de documentos legales y editoriales (R36): filas planas con separador y chevrón. */
export function PantallaLegalIndice() {
  const t = useTranslations();
  const router = useRouter();
  const entradas = [
    { clave: "aviso", titulo: t("legal_notice_title"), ruta: "/paginas/legal/aviso" },
    { clave: "terminos", titulo: t("legal_terms_short"), ruta: "/paginas/legal/terminos" },
    { clave: "privacidad", titulo: t("legal_privacy_title"), ruta: "/paginas/legal/privacidad" },
    { clave: "quienes", titulo: t("about_title"), ruta: "/paginas/quienes-somos" },
    { clave: "editorial", titulo: t("editorial_title"), ruta: "/paginas/politica-editorial" },
    { clave: "cookies", titulo: t("legal_cookies_title"), ruta: "/paginas/legal/cookies" },
  ] as const;

  return (
    <PaginaTexto titulo={t("account_legal")}>
      <View>
        {entradas.map((item, i) => (
          <FilaPlana
            key={item.clave}
            primera={i === 0}
            titulo={item.titulo}
            final={<Chevron />}
            alPulsar={() => router.push(item.ruta)}
          />
        ))}
      </View>
    </PaginaTexto>
  );
}

/** Un documento legal con su resumen al principio y la lista de los demás al final. */
export function PantallaLegalDoc({ doc }: { doc: DocumentoLegal }) {
  const t = useTranslations();
  const idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const resumen = RESUMEN[doc];
  return (
    <PaginaTexto titulo={t(TITULO[doc].corto)}>
      <Titular>{t(TITULO[doc].largo)}</Titular>
      <Parrafo muted>{t("app_cuenta_legal_fecha", { date: fechaLarga(FECHA_LEGAL, idioma), version: VERSION_LEGAL })}</Parrafo>
      {resumen.length > 0 ? (
        <View style={[styles.resumen, { backgroundColor: color.surface }]} accessibilityLabel={t("legal_summary_aria")}>
          <Text style={[styles.resumenTitulo, { color: color.ink }]}>{t("legal_summary_heading")}</Text>
          {resumen.map((clave) => (
            <Text key={clave} style={[styles.resumenLinea, { color: color.ink2 }]}>• {t(clave)}</Text>
          ))}
        </View>
      ) : null}
      <BloquesLegales bloques={BLOQUES[doc]} />
      <OtrosDocumentos actual={doc} documentos={DOCUMENTOS_LEGALES} />
    </PaginaTexto>
  );
}

const styles = StyleSheet.create({
  resumen: { borderRadius: 14, padding: 16, gap: 8 },
  resumenTitulo: { fontSize: 16, lineHeight: 21, fontWeight: "700" },
  resumenLinea: { fontSize: 15, lineHeight: 21 },
});
