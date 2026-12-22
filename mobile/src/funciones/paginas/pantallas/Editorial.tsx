import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { urlWeb } from "@/compartido/idioma/urlWeb";
import { Chevron } from "@/compartido/ui/Fila";
import { FECHA_EDITORIAL_PUBLICA, BLOQUES_QUIENES } from "../modelo/paginas";
import { FilaPlana, PaginaTexto, Parrafo, Rico, Subtitulo, Titular, fechaLarga } from "./Texto";

const WEB = "https://vennett.app";
const TITULAR_NOMBRE = "Manuel Llao";

/** Quiénes somos: lectura editorial limpia sin tarjetas innecesarias. */
export function PantallaQuienesSomos() {
  const t = useTranslations();
  const idioma = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const flecha = <Chevron />;
  return (
    <PaginaTexto titulo={t("about_title")}>
      <Titular>{t("about_title")}</Titular>
      <Parrafo>{t("about_lead")}</Parrafo>

      <Subtitulo>{t("about_quien_titulo")}</Subtitulo>
      <Parrafo>{t("about_quien", { titular: TITULAR_NOMBRE })}</Parrafo>
      <FilaPlana primera fuerte titulo={t("about_aviso")} subtitulo={t("about_aviso_sub")} final={flecha} alPulsar={() => router.push("/paginas/legal/aviso")} />

      <Subtitulo>{t("about_hacemos_titulo")}</Subtitulo>
      <View>
        <FilaPlana primera fuerte titulo={t("about_liga")} subtitulo={t("about_liga_sub")} final={flecha} alPulsar={() => router.navigate("/(pestanas)/liga")} />
        <FilaPlana fuerte titulo={t("about_criptico")} subtitulo={t("about_criptico_sub")} final={flecha} alPulsar={() => void WebBrowser.openBrowserAsync(urlWeb(WEB, idioma, "/criptico"))} />
        <FilaPlana fuerte titulo={t("about_blog")} subtitulo={t("about_blog_sub")} final={flecha} alPulsar={() => void WebBrowser.openBrowserAsync(urlWeb(WEB, idioma, "/blog"))} />
      </View>

      <Subtitulo>{t("about_ia_titulo")}</Subtitulo>
      <Parrafo>{t("about_ia")}</Parrafo>
      <FilaPlana primera fuerte titulo={t("help_ai_or_code_heading")} subtitulo={t("help_title")} final={flecha} alPulsar={() => router.push("/paginas/como-funciona")} />

      <Subtitulo>{t("about_porque_titulo")}</Subtitulo>
      <Parrafo>{t("about_porque")}</Parrafo>
      <Subtitulo>{t("about_pago_titulo")}</Subtitulo>
      <Parrafo>{t("about_pago")}</Parrafo>
      <Subtitulo>{t("about_escribenos_titulo")}</Subtitulo>
      <Rico texto={t("about_escribenos")} />

      <FilaPlana primera fuerte titulo={t("editorial_title")} subtitulo={t("editorial_lead")} final={flecha} alPulsar={() => router.push("/paginas/politica-editorial")} />
    </PaginaTexto>
  );
}

/** Política editorial: qué publicamos, cómo lo hacemos y qué hacemos si nos equivocamos. */
export function PantallaPoliticaEditorial() {
  const t = useTranslations();
  const idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const publicamos = ["blog", "guias", "criptico", "cifras", "notas"] as const;
  return (
    <PaginaTexto titulo={t("editorial_title")}>
      <Titular>{t("editorial_title")}</Titular>
      <Parrafo>{t("editorial_lead")}</Parrafo>

      <Subtitulo>{t("editorial_publicamos_titulo")}</Subtitulo>
      <View>
        {publicamos.map((clave, i) => (
          <FilaPlana key={clave} primera={i === 0} fuerte titulo={t(`editorial_${clave}`)} subtitulo={t(`editorial_${clave}_sub`)} />
        ))}
      </View>

      {BLOQUES_QUIENES.map((bloque) => (
        <View key={bloque.titulo} style={styles.bloque}>
          <Subtitulo>{t(bloque.titulo)}</Subtitulo>
          {bloque.textos.map((clave) => (
            <Rico key={clave} texto={t(clave)} />
          ))}
        </View>
      ))}

      <Text style={[styles.mini, { color: color.muted }]}>
        {t("editorial_pie", { fecha: fechaLarga(FECHA_EDITORIAL_PUBLICA, idioma) })}
      </Text>
      <Pressable accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(urlWeb(WEB, idioma, "/politica-editorial"))} hitSlop={8} style={styles.enlace}>
        <Text style={[styles.enlaceTexto, { color: color.accent }]}>vennett.app</Text>
      </Pressable>
    </PaginaTexto>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 8 },
  mini: { fontSize: 13, lineHeight: 18 },
  enlace: { minHeight: 40, justifyContent: "center", alignSelf: "flex-start" },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
});
