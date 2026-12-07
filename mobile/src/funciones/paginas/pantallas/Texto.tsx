import type { ReactNode } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Lista } from "@/compartido/ui/Lista";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import type { Bloque, DocumentoLegal, Linea } from "../modelo/legal";

type T = (clave: string, valores?: Record<string, string | number>) => string;

const CORREOS = {
  info: "info@vennett.app",
  legal: "legal@vennett.app",
  abuso: "abuse@vennett.app",
} as const;

/** Página de texto con cabecera nativa y volver: lo que comparten las páginas de contenido y los legales. */
export function PaginaTexto({ titulo, conBarra = false, children }: { titulo: string; conBarra?: boolean; children: ReactNode }) {
  return <PaginaDetalle titulo={titulo} conBarra={conBarra}>{children}</PaginaDetalle>;
}

/** Un texto con etiquetas de la web: <b> en negrita, <correo></correo> como enlace al correo y <link> hacia `alEnlace`. */
export function Rico({ texto, uso = "general", alEnlace }: {
  texto: string;
  uso?: "info" | "legal" | "abuso" | "general";
  alEnlace?: () => void;
}) {
  const { color } = useTema();
  const idioma = useLocale() === "en" ? "en" : "es";
  const correo = uso === "general" ? (idioma === "en" ? "hello@vennett.app" : "hola@vennett.app") : CORREOS[uso];
  const partes = texto.split(/(<b>[\s\S]*?<\/b>|<link>[\s\S]*?<\/link>|<correo><\/correo>)/);
  return (
    <Text style={{ color: color.ink2 }}>
      {partes.map((p, i) => {
        if (p === "<correo></correo>") {
          return <Text key={i} accessibilityRole="link" onPress={() => void Linking.openURL(`mailto:${correo}`)} style={{ color: color.accent, fontWeight: "600" }}>{correo}</Text>;
        }
        const enlace = /^<link>([\s\S]*)<\/link>$/.exec(p);
        if (enlace) {
          return <Text key={i} accessibilityRole={alEnlace ? "link" : undefined} onPress={alEnlace} style={{ color: color.accent, fontWeight: "600" }}>{enlace[1]}</Text>;
        }
        const negrita = /^<b>([\s\S]*)<\/b>$/.exec(p);
        if (negrita) return <Text key={i} style={{ fontWeight: "700", color: color.ink }}>{negrita[1]}</Text>;
        return <Text key={i}>{p}</Text>;
      })}
    </Text>
  );
}

/** Título grande de una página de texto. */
export function Titular({ children }: { children: ReactNode }) {
  const { color } = useTema();
  return <Text accessibilityRole="header" style={{ color: color.ink, fontSize: 30, fontWeight: "700", letterSpacing: -0.5, lineHeight: 36 }}>{children}</Text>;
}

/** Subtítulo de sección. */
export function Subtitulo({ children }: { children: ReactNode }) {
  const { color } = useTema();
  return <Text accessibilityRole="header" style={{ color: color.ink, fontSize: 19, fontWeight: "700", marginTop: 8 }}>{children}</Text>;
}

/** Texto corrido, con negritas y enlaces de la misma frase. */
export function Parrafo({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  const { color, medidas } = useTema();
  return <Text style={{ color: muted ? color.muted : color.ink2, fontSize: medidas.controlFont, lineHeight: 24 }}>{children}</Text>;
}

/** Una frase formada por partes: claves, negritas, literales, correos y enlaces a otros documentos. */
/** Los textos legales traen **<b>…</b>** dentro: se pintan en negrita en vez de salir como etiquetas. */
function negritas(texto: string, tinta: string) {
  return texto.split(/(<b>[\s\S]*?<\/b>)/).map((trozo, j) => {
    const negrita = /^<b>([\s\S]*)<\/b>$/.exec(trozo);
    return negrita ? <Text key={j} style={{ fontWeight: "700", color: tinta }}>{negrita[1]}</Text> : <Text key={j}>{trozo}</Text>;
  });
}

export function Frase({ partes, t, idioma }: { partes: Linea; t: T; idioma: "es" | "en" }) {
  const router = useRouter();
  const { color } = useTema();
  return (
    <Text style={{ color: color.ink2 }}>
      {partes.map((p, i) => {
        if (typeof p === "string") return <Text key={i}>{negritas(t(p), color.ink)}</Text>;
        if ("b" in p) return <Text key={i} style={{ fontWeight: "700", color: color.ink }}>{negritas(t(p.b), color.ink)}</Text>;
        if ("t" in p) return <Text key={i}>{p.t}</Text>;
        if ("c" in p) {
          const correo = p.c === "general" ? (idioma === "en" ? "hello@vennett.app" : "hola@vennett.app") : CORREOS[p.c];
          return <Text key={i} accessibilityRole="link" onPress={() => void Linking.openURL(`mailto:${correo}`)} style={{ color: color.accent, fontWeight: "600" }}>{correo}</Text>;
        }
        return (
          <Text key={i} accessibilityRole="link" onPress={() => router.push(`/paginas/legal/${p.l}`)} style={{ color: color.accent, fontWeight: "600" }}>
            {/* El nombre del documento es su título de la lista. */}
            {t(TITULO_DOC[p.l])}
          </Text>
        );
      })}
    </Text>
  );
}

const TITULO_DOC: Record<DocumentoLegal, string> = {
  aviso: "legal_notice_title",
  privacidad: "legal_privacy_policy",
  terminos: "legal_terms_title",
  cookies: "legal_cookies_policy",
};

/** Un documento legal: sus bloques en orden, con la tabla de cookies incluida. */
export function BloquesLegales({ bloques }: { bloques: Bloque[] }) {
  const t = useTranslations();
  const idioma = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  return (
    <View style={{ gap: 14 }}>
      {bloques.map((b, i) => {
        if ("h2" in b) return <Subtitulo key={i}>{t(b.h2)}</Subtitulo>;
        if ("p" in b) return <Parrafo key={i}><Frase partes={b.p} t={t} idioma={idioma} /></Parrafo>;
        if ("ul" in b) {
          return (
            <View key={i} style={{ gap: 8 }}>
              {b.ul.map((linea, j) => (
                <View key={j} style={{ flexDirection: "row", gap: 10 }}>
                  <Text style={{ color: color.muted, fontSize: medidas.controlFont, lineHeight: 24 }}>•</Text>
                  <Text style={{ flex: 1, color: color.ink2, fontSize: medidas.controlFont, lineHeight: 24 }}>
                    <Frase partes={linea} t={t} idioma={idioma} />
                  </Text>
                </View>
              ))}
            </View>
          );
        }
        return (
          <View key={i} style={[styles.tabla, { borderColor: color.line, borderRadius: medidas.controlRadius }]}>
            <View style={[styles.fila, { backgroundColor: color.surface }]}>
              {b.tabla.cab.map((c) => <Text key={c} style={[styles.celda, { color: color.muted, fontWeight: "600", fontSize: 13 }]}>{t(c)}</Text>)}
            </View>
            {b.tabla.filas.map((fila, j) => (
              <View key={j} style={[styles.fila, { borderTopColor: color.line }]}>
                {fila.map((celda, k) => (
                  <Text key={k} style={[styles.celda, { color: color.ink2, fontSize: 13, lineHeight: 18 }]}>
                    <Frase partes={celda} t={t} idioma={idioma} />
                  </Text>
                ))}
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

/** Otros documentos legales, como enlaces de lista. */
export function OtrosDocumentos({ actual, documentos }: { actual: DocumentoLegal | null; documentos: { clave: DocumentoLegal; titulo: string }[] }) {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: color.muted, fontSize: 13, fontWeight: "600", paddingHorizontal: 4 }}>{t("legal_other_documents_aria")}</Text>
      <Lista>
        {documentos.filter((d) => d.clave !== actual).map((d) => (
          <Fila key={d.clave} titulo={t(d.titulo)} final={<Chevron />} alPulsar={() => router.push(`/paginas/legal/${d.clave}`)} />
        ))}
      </Lista>
    </View>
  );
}

export function fechaLarga(iso: string, idioma: "es" | "en"): string {
  return new Intl.DateTimeFormat(idioma === "en" ? "en-GB" : "es-ES", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

const styles = StyleSheet.create({
  tabla: { borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  fila: { flexDirection: "row", paddingVertical: 10, paddingHorizontal: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 8 },
  celda: { flex: 1 },
});
