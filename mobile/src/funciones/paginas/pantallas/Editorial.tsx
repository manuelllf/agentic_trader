import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { FECHA_EDITORIAL_PUBLICA, BLOQUES_QUIENES } from "../modelo/paginas";
import { PaginaTexto, Parrafo, Rico, Subtitulo, Titular, fechaLarga } from "./Texto";

/** Dirección pública de la web: las páginas de contenido se leen en el navegador del sistema. */
const WEB = "https://vennett.app";
const TITULAR_NOMBRE = "Manuel Llao Freire";

/** Un bloque de texto en una tarjeta suave, como las celdas de texto de la web. */
function Tarjeta({ children }: { children: React.ReactNode }) {
  const { color, medidas } = useTema();
  return <View style={{ backgroundColor: color.surface, borderRadius: medidas.radiusCard, padding: 16 }}>{children}</View>;
}

/** Quiénes somos: qué es Vennett, quién está detrás y dónde leer cada cosa. */
export function PantallaQuienesSomos() {
  const t = useTranslations();
  const router = useRouter();
  const flecha = <Chevron />;
  return (
    <PaginaTexto titulo={t("about_title")}>
      <Titular>{t("about_title")}</Titular>
      <Parrafo>{t("about_lead")}</Parrafo>

      <Subtitulo>{t("about_quien_titulo")}</Subtitulo>
      <Tarjeta><Parrafo>{t("about_quien", { titular: TITULAR_NOMBRE })}</Parrafo></Tarjeta>
      <Lista>
        <Fila titulo={t("about_aviso")} subtitulo={t("about_aviso_sub")} final={flecha} alPulsar={() => router.push("/paginas/legal/aviso")} />
      </Lista>

      <Subtitulo>{t("about_hacemos_titulo")}</Subtitulo>
      <Lista>
        <Fila titulo={t("about_liga")} subtitulo={t("about_liga_sub")} final={flecha} alPulsar={() => router.navigate("/(pestanas)/liga")} />
        <Fila titulo={t("about_criptico")} subtitulo={t("about_criptico_sub")} final={flecha} alPulsar={() => void WebBrowser.openBrowserAsync(`${WEB}/criptico`)} />
        <Fila titulo={t("about_blog")} subtitulo={t("about_blog_sub")} final={flecha} alPulsar={() => void WebBrowser.openBrowserAsync(`${WEB}/blog`)} />
      </Lista>

      <Subtitulo>{t("about_ia_titulo")}</Subtitulo>
      <Tarjeta><Parrafo>{t("about_ia")}</Parrafo></Tarjeta>
      <Lista>
        <Fila titulo={t("help_ai_or_code_heading")} subtitulo={t("help_title")} final={flecha} alPulsar={() => router.push("/paginas/como-funciona")} />
      </Lista>

      <Subtitulo>{t("about_porque_titulo")}</Subtitulo>
      <Tarjeta><Parrafo>{t("about_porque")}</Parrafo></Tarjeta>
      <Subtitulo>{t("about_pago_titulo")}</Subtitulo>
      <Tarjeta><Parrafo>{t("about_pago")}</Parrafo></Tarjeta>
      <Subtitulo>{t("about_escribenos_titulo")}</Subtitulo>
      <Tarjeta><Rico texto={t("about_escribenos")} /></Tarjeta>

      <Lista>
        <Fila titulo={t("editorial_title")} subtitulo={t("editorial_lead")} final={flecha} alPulsar={() => router.push("/paginas/politica-editorial")} />
      </Lista>
    </PaginaTexto>
  );
}

/** Política editorial: qué publicamos, cómo lo hacemos y qué hacemos si nos equivocamos. */
export function PantallaPoliticaEditorial() {
  const t = useTranslations();
  const idioma = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const publicamos = ["blog", "guias", "criptico", "cifras", "notas"] as const;
  return (
    <PaginaTexto titulo={t("editorial_title")}>
      <Titular>{t("editorial_title")}</Titular>
      <Parrafo>{t("editorial_lead")}</Parrafo>

      <Subtitulo>{t("editorial_publicamos_titulo")}</Subtitulo>
      <Lista>
        {publicamos.map((clave) => (
          <Fila key={clave} titulo={t(`editorial_${clave}`)} subtitulo={t(`editorial_${clave}_sub`)} />
        ))}
      </Lista>

      {BLOQUES_QUIENES.map((bloque) => (
        <View key={bloque.titulo} style={{ gap: 10 }}>
          <Subtitulo>{t(bloque.titulo)}</Subtitulo>
          {bloque.textos.map((clave) => (
            <Tarjeta key={clave}><Rico texto={t(clave)} /></Tarjeta>
          ))}
        </View>
      ))}

      <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>
        {t("editorial_pie", { fecha: fechaLarga(FECHA_EDITORIAL_PUBLICA, idioma) })}
      </Text>
      <Pressable accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(`${WEB}/politica-editorial`)} hitSlop={8}>
        <Text style={{ color: color.accent, fontSize: 15, fontWeight: "600" }}>vennett.app</Text>
      </Pressable>
    </PaginaTexto>
  );
}
