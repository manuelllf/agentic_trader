import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Deslizador } from "@/compartido/ui/Deslizador";
import { Escudo } from "@/compartido/ui/Escudo";
import { CASA, type ClaveCasa } from "@/compartido/ui/casas";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { useCiclo, useMercadoAprender, usePrimerosPasos } from "../consultas/aprender";
import { GUIAS, pasanConRoe, type CicloAprender, type Guia, type MercadoAprender } from "../modelo/aprender";
import { PaginaTexto, Parrafo, Rico, Subtitulo, Titular } from "./Texto";

type Idioma = "es" | "en";
const fechaDia = (iso: string, idioma: Idioma) =>
  new Date(iso).toLocaleDateString(idioma === "en" ? "en-GB" : "es-ES", { weekday: "long", day: "numeric", month: "long" });
const soloHora = (iso: string, idioma: Idioma) =>
  new Date(iso).toLocaleTimeString(idioma === "en" ? "en-GB" : "es-ES", { hour: "2-digit", minute: "2-digit" });

/** Rellena las etiquetas vacías de la web (<fecha></fecha>, <hora></hora>) con sus valores. */
function rellenar(texto: string, valores: { fecha?: string; hora?: string }): string {
  return texto.replace("<fecha></fecha>", valores.fecha ?? "").replace("<hora></hora>", valores.hora ?? "");
}

/** Aprender (página 50): tus primeros pasos y las guías, en orden. */
export function PantallaAprender() {
  const t = useTranslations();
  const router = useRouter();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const ciclo = useCiclo();
  const dentro = useSesion().estado === "dentro";
  const pasos = usePrimerosPasos(dentro);

  const hechos = pasos.data && pasos.data.estrategia && pasos.data.apuntada && pasos.data.jornada_cerrada;

  return (
    <PaginaTexto titulo={t("learn_title")}>
      <Titular>{t("learn_heading")}</Titular>
      <Rico texto={t("learn_lead")} alEnlace={() => router.push("/paginas/como-funciona")} />

      {dentro && pasos.data && !hechos ? (
        <View style={{ gap: 10 }}>
          <Subtitulo>{t("learn_pasos_titulo")}</Subtitulo>
          <Lista>
            <Paso titulo={t("learn_paso_cuenta")} hecho />
            <Paso titulo={t("learn_paso_estrategia")} nota={t("learn_paso_estrategia_nota")} hecho={pasos.data.estrategia} accion={!pasos.data.estrategia ? { texto: t("learn_crear"), onPress: () => router.navigate("/(pestanas)/crear") } : undefined} />
            <Paso
              titulo={t("learn_paso_apuntar")}
              nota={ciclo.data ? rellenar(t("learn_paso_apuntar_nota"), { fecha: fechaDia(ciclo.data.corte, idioma), hora: soloHora(ciclo.data.corte, idioma) }) : undefined}
              hecho={pasos.data.apuntada}
            />
            <Paso
              titulo={t("learn_paso_jornada")}
              nota={ciclo.data ? rellenar(t("learn_paso_jornada_nota"), { fecha: fechaDia(ciclo.data.cierre_jornada, idioma) }) : undefined}
              hecho={pasos.data.jornada_cerrada}
            />
          </Lista>
        </View>
      ) : null}

      <Subtitulo>{t("learn_guias_titulo")}</Subtitulo>
      <Lista>
        {GUIAS.map((g, i) => (
          <Fila
            key={g.slug}
            inicio={<Text style={{ color: color.accent, fontWeight: "700", width: 20, textAlign: "center" }}>{i + 1}</Text>}
            titulo={t(`learn_${g.clave}_t`)}
            subtitulo={t(`learn_${g.clave}_desc`)}
            final={<Text style={{ color: color.muted, fontSize: 13 }}>{t("learn_minutos", { n: g.minutos })}</Text>}
            alPulsar={() => router.push(`/paginas/aprender/${g.slug}`)}
          />
        ))}
      </Lista>

      {ciclo.data ? (
        <Lista>
          <Fila
            titulo={t("learn_proximo")}
            subtitulo={new Date(ciclo.data.corte).toLocaleDateString(idioma === "en" ? "en-GB" : "es-ES", { weekday: "long", day: "numeric", month: "long" })}
            final={<Text style={{ color: color.ink, fontWeight: "700", fontSize: 17 }}>{soloHora(ciclo.data.corte, idioma)}</Text>}
          />
        </Lista>
      ) : ciclo.isPending ? <ActivityIndicator color={color.muted} /> : null}
      <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("help_disclaimer")}</Text>
    </PaginaTexto>
  );
}

function Paso({ titulo, nota, hecho, accion }: {
  titulo: string; nota?: string; hecho: boolean; accion?: { texto: string; onPress: () => void };
}) {
  const { color, medidas } = useTema();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 14 }}>
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: hecho ? color.accent : color.line, backgroundColor: hecho ? color.accent : "transparent", alignItems: "center", justifyContent: "center" }}>
        {hecho ? <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700" }}>✓</Text> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: color.ink, fontWeight: "600", fontSize: medidas.controlFont }}>{titulo}</Text>
        {nota ? <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 18 }}>{nota}</Text> : null}
      </View>
      {accion ? (
        <Pressable accessibilityRole="button" onPress={accion.onPress} hitSlop={8}>
          <Text style={{ color: color.accent, fontWeight: "600" }}>{accion.texto}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Una guía de Aprender: su cuerpo, la siguiente y la ayuda. Las cifras salen de la última foto. */
export function PantallaGuia({ slug }: { slug: string }) {
  const t = useTranslations();
  const router = useRouter();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const indice = GUIAS.findIndex((g) => g.slug === slug);
  const guia = GUIAS[indice];
  const ciclo = useCiclo();
  const mercado = useMercadoAprender();

  if (!guia) return <PaginaTexto titulo={t("learn_title")}><Parrafo>{t("app_error_generico")}</Parrafo></PaginaTexto>;
  const siguiente: Guia | undefined = GUIAS[indice + 1];

  return (
    <PaginaTexto titulo={t("learn_guia_n", { n: indice + 1, total: GUIAS.length })}>
      <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("learn_minutos", { n: guia.minutos })}</Text>
      <Titular>{t(`learn_${guia.clave}_t`)}</Titular>
      <Parrafo>{t(`learn_${guia.clave}_lead`)}</Parrafo>

      <CuerpoGuia clave={guia.clave} ciclo={ciclo.data ?? null} mercado={mercado.data ?? null} idioma={idioma} />

      {siguiente ? (
        <Lista>
          <Fila titulo={t(`learn_${siguiente.clave}_t`)} subtitulo={t("learn_siguiente")} final={<Chevron />} alPulsar={() => router.push(`/paginas/aprender/${siguiente.slug}`)} />
        </Lista>
      ) : (
        <Lista>
          <Fila titulo={t("learn_fin_accion")} subtitulo={t("learn_fin_t")} final={<Chevron />} alPulsar={() => router.navigate("/(pestanas)/crear")} />
        </Lista>
      )}
      <Rico texto={t("learn_ayuda")} />
    </PaginaTexto>
  );
}

function CuerpoGuia({ clave, ciclo, mercado, idioma }: {
  clave: Guia["clave"]; ciclo: CicloAprender | null; mercado: MercadoAprender | null; idioma: Idioma;
}) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const seccion = (titulo: string, texto: string) => (
    <View key={titulo} style={{ gap: 8 }}>
      <Subtitulo>{t(titulo)}</Subtitulo>
      <Rico texto={t(texto)} />
    </View>
  );

  if (clave === "g1") {
    return (
      <View style={{ gap: 14 }}>
        {seccion("learn_g1_ano_t", "learn_g1_ano_d")}
        {seccion("learn_g1_indice_t", "learn_g1_indice_d")}
        <Subtitulo>{t("learn_g1_casa_t")}</Subtitulo>
        <Lista>
          {(["alpha", "omega", "lambda"] as ClaveCasa[]).map((c) => (
            <Fila
              key={c}
              inicio={<Escudo nombre={t(`learn_g1_${c}_t`)} valor={{ forma: "circulo", dibujo: "liso", color1: CASA[c].color, color2: CASA[c].color, iniciales: CASA[c].glifo }} casa={c} baldosa tamano={32} />}
              titulo={t(`learn_g1_${c}_t`)}
              subtitulo={t(`learn_g1_${c}_d`)}
            />
          ))}
        </Lista>
        <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("learn_g1_casa_nota")}</Text>
      </View>
    );
  }

  if (clave === "g2") {
    return <G2 mercado={mercado} />;
  }

  if (clave === "g3") {
    return (
      <View style={{ gap: 14 }}>
        {ciclo ? (
          <Lista>
            <Fila titulo={t("learn_g3_escaneo_t")} subtitulo={t("learn_g3_escaneo_d")} />
            <Fila titulo={t("learn_g3_cierre_t")} subtitulo={t("learn_g3_cierre_d")} />
            <Fila titulo={t("learn_g3_corte_t")} subtitulo={t("learn_g3_corte_d")} final={<Text style={{ color: color.ink, fontWeight: "600" }}>{new Date(ciclo.corte).toLocaleString(idioma === "en" ? "en-GB" : "es-ES", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</Text>} />
            <Fila titulo={t("learn_g3_cambios_t")} subtitulo={t("learn_g3_cambios_d")} />
            <Fila titulo={t("learn_g3_apertura_t")} subtitulo={t("learn_g3_apertura_d")} />
          </Lista>
        ) : null}
        <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("learn_g3_ventana")}</Text>
        {seccion("learn_g3_porque_t", "learn_g3_porque_d")}
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      {seccion("learn_g4_rent_t", "learn_g4_rent_d")}
      {ciclo ? (
        <View style={{ gap: 8 }}>
          <Subtitulo>{t("learn_g4_puntos_t")}</Subtitulo>
          <Parrafo>{t("learn_g4_puntos_intro")}</Parrafo>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Chip texto={String(ciclo.puntos.pierde)} tono="mal" />
            <Chip texto={String(ciclo.puntos.empata)} tono="neutro" />
            <Chip texto={String(ciclo.puntos.gana)} tono="bien" />
          </View>
          <Text style={{ color: color.muted, fontSize: 13 }}>{`${t("learn_g4_peor")} · ${t("learn_g4_mejor")}`}</Text>
          <Rico texto={t("learn_g4_puntos_d", { banda: ciclo.puntos.banda, gana: ciclo.puntos.gana, empata: ciclo.puntos.empata, pierde: ciclo.puntos.pierde })} />
        </View>
      ) : null}
      {seccion("learn_g4_jornadas_t", "learn_g4_jornadas_d")}
      <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("learn_g4_provisional")}</Text>
    </View>
  );
}

function Chip({ texto, tono }: { texto: string; tono: "bien" | "mal" | "neutro" }) {
  const { color } = useTema();
  const fondo = tono === "bien" ? color.goodBg : tono === "mal" ? color.badBg : color.flatBg;
  const tinta = tono === "bien" ? color.good : tono === "mal" ? color.bad : color.ink;
  return (
    <View style={{ minWidth: 48, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, backgroundColor: fondo, alignItems: "center" }}>
      <Text style={{ color: tinta, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{texto}</Text>
    </View>
  );
}

/** Cómo leer el ROE: el deslizador enseña cuántas empresas pasan con cada umbral, con la foto de hoy. */
function G2({ mercado }: { mercado: MercadoAprender | null }) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const minimo = mercado?.roe.minimo ?? 0;
  const maximo = mercado?.roe.maximo ?? 100;
  const paso = mercado?.roe.paso ?? 1;
  const defecto = mercado?.roe.defecto ?? 10;
  const [umbral, setUmbral] = useState(defecto);
  const pasan = mercado ? pasanConRoe(mercado, umbral) : null;
  return (
    <View style={{ gap: 14 }}>
      {mercado && mercado.total > 0 ? (
        <View style={{ gap: 10 }}>
          <Text style={{ color: color.muted, fontSize: 13, fontWeight: "600" }}>{t("learn_g2_regla")}</Text>
          <Text style={{ color: color.ink, fontSize: 26, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{t("learn_g2_valor", { umbral })}</Text>
          <Deslizador etiqueta={t("learn_g2_deslizador_aria")} min={minimo} max={maximo} paso={paso} valor={umbral} alCambiar={setUmbral} />
          <Text style={{ color: color.ink, fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{pasan ?? "–"}</Text>
          <Text style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("learn_g2_pasan", { umbral, total: mercado.total })}</Text>
          <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18 }}>{t("learn_g2_fuente")}</Text>
        </View>
      ) : null}
      {(["idea", "reglas", "criterios", "cartera", "revisar"] as const).map((p, i) => (
        <View key={p} style={{ gap: 4 }}>
          <Text style={{ color: color.ink, fontWeight: "700", fontSize: 16 }}>{`${i + 1}. ${t(`learn_g2_${p}_t`)}`}</Text>
          <Parrafo>{t(`learn_g2_${p}_d`)}</Parrafo>
        </View>
      ))}
    </View>
  );
}
