import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Deslizador } from "@/compartido/ui/Deslizador";
import { Escudo } from "@/compartido/ui/Escudo";
import { CASA, type ClaveCasa } from "@/compartido/ui/casas";
import { Chevron } from "@/compartido/ui/Fila";
import { useCiclo, useMercadoAprender, usePrimerosPasos } from "../consultas/aprender";
import { GUIAS, pasanConRoe, type CicloAprender, type Guia, type MercadoAprender } from "../modelo/aprender";
import { FilaPlana, PaginaTexto, Parrafo, Rico, Subtitulo, Titular } from "./Texto";

type Idioma = "es" | "en";
const soloHora = (iso: string, idioma: Idioma) =>
  new Date(iso).toLocaleTimeString(idioma === "en" ? "en-GB" : "es-ES", { hour: "2-digit", minute: "2-digit" });

/** Aprender (R37): tu primer mes, lista de primeros pasos con círculo y guías en filas planas. */
export function PantallaAprender() {
  const t = useTranslations();
  const router = useRouter();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const ciclo = useCiclo();
  const dentro = useSesion().estado === "dentro";
  const pasos = usePrimerosPasos(dentro);

  const listaPasos = [
    { clave: "cuenta", titulo: t("learn_paso_cuenta"), hecho: dentro, alPulsar: !dentro ? () => router.push("/(acceso)/registrar") : undefined },
    { clave: "estrategia", titulo: t("learn_paso_estrategia"), hecho: !!pasos.data?.estrategia, alPulsar: !pasos.data?.estrategia ? () => router.navigate("/(pestanas)/crear") : undefined },
    { clave: "apuntar", titulo: t("learn_paso_apuntar"), hecho: !!pasos.data?.apuntada, alPulsar: undefined },
    { clave: "jornada", titulo: t("learn_paso_jornada"), hecho: !!pasos.data?.jornada_cerrada, alPulsar: undefined },
  ];

  return (
    <PaginaTexto titulo={t("app_cuenta_aprender")} tituloAlBajar>
      <Titular>{t("learn_heading")}</Titular>

      <View>
        <Subtitulo>{t("learn_pasos_titulo")}</Subtitulo>
        <View style={styles.lista}>
          {listaPasos.map((p, i) => (
            <FilaPlana
              key={p.clave}
              primera={i === 0}
              minHeight={50}
              titulo={p.titulo}
              apagada={p.hecho}
              alPulsar={p.alPulsar}
              inicio={
                <View
                  accessibilityLabel={p.hecho ? t("app_cuenta_aprender_hecho") : t("app_cuenta_aprender_pendiente")}
                  style={[
                    styles.radio,
                    {
                      borderColor: p.hecho ? color.accent : color.line2,
                      borderWidth: p.hecho ? 7 : 2,
                    },
                  ]}
                />
              }
            />
          ))}
        </View>
      </View>

      <View>
        <Subtitulo>{t("learn_guias_titulo")}</Subtitulo>
        <View style={styles.lista}>
          {GUIAS.map((g, i) => (
            <FilaPlana
              key={g.slug}
              primera={i === 0}
              fuerte
              titulo={t(`learn_${g.clave}_t`)}
              subtitulo={t("learn_minutos", { n: g.minutos })}
              final={<Chevron />}
              alPulsar={() => router.push(`/paginas/aprender/${g.slug}`)}
            />
          ))}
        </View>
      </View>

      {ciclo.data ? (
        <FilaPlana
          primera
          fuerte
          titulo={t("learn_proximo")}
          subtitulo={new Date(ciclo.data.corte).toLocaleDateString(idioma === "en" ? "en-GB" : "es-ES", { weekday: "long", day: "numeric", month: "long" })}
          final={<Text style={[styles.hora, { color: color.ink }]}>{soloHora(ciclo.data.corte, idioma)}</Text>}
        />
      ) : ciclo.isPending ? (
        <ActivityIndicator color={color.muted} />
      ) : null}

      <Text style={[styles.mini, { color: color.muted }]}>{t("help_disclaimer")}</Text>
    </PaginaTexto>
  );
}

/** Una guía de Aprender (R38): lectura limpia, datos de la última foto y botón principal abajo. */
export function PantallaGuia({ slug }: { slug: string }) {
  const t = useTranslations();
  const router = useRouter();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const indice = GUIAS.findIndex((g) => g.slug === slug);
  const guia = GUIAS[indice];
  const ciclo = useCiclo();
  const mercado = useMercadoAprender();

  if (!guia) return <PaginaTexto titulo={t("app_cuenta_aprender")}><Parrafo>{t("app_error_generico")}</Parrafo></PaginaTexto>;
  const siguiente: Guia | undefined = GUIAS[indice + 1];

  return (
    <PaginaTexto titulo={t("learn_guia_n", { n: indice + 1, total: GUIAS.length })}>
      <Titular>{t(`learn_${guia.clave}_t`)}</Titular>
      <Parrafo>{t(`learn_${guia.clave}_lead`)}</Parrafo>

      <CuerpoGuia clave={guia.clave} ciclo={ciclo.data ?? null} mercado={mercado.data ?? null} idioma={idioma} />

      <View style={styles.cta}>
        {siguiente ? (
          <Boton
            texto={t("app_cuenta_guia_siguiente")}
            onPress={() => router.replace(`/paginas/aprender/${siguiente.slug}`)}
          />
        ) : (
          <Boton
            texto={t("app_cuenta_crear_estrategia")}
            onPress={() => router.navigate("/(pestanas)/crear")}
          />
        )}
      </View>
      <Rico texto={t("learn_ayuda")} />
    </PaginaTexto>
  );
}

function CuerpoGuia({ clave, ciclo, mercado, idioma }: {
  clave: Guia["clave"]; ciclo: CicloAprender | null; mercado: MercadoAprender | null; idioma: Idioma;
}) {
  const t = useTranslations();
  const { color } = useTema();
  const seccion = (titulo: string, texto: string) => (
    <View key={titulo} style={styles.bloque}>
      <Subtitulo>{t(titulo)}</Subtitulo>
      <Rico texto={t(texto)} />
    </View>
  );

  if (clave === "g1") {
    return (
      <View style={styles.cuerpo}>
        {seccion("learn_g1_ano_t", "learn_g1_ano_d")}
        {seccion("learn_g1_indice_t", "learn_g1_indice_d")}
        <Subtitulo>{t("learn_g1_casa_t")}</Subtitulo>
        <View>
          {(["alpha", "omega", "lambda"] as ClaveCasa[]).map((c, i) => (
            <FilaPlana
              key={c}
              primera={i === 0}
              fuerte
              inicio={<Escudo nombre={t(`learn_g1_${c}_t`)} valor={{ forma: "circulo", dibujo: "liso", color1: CASA[c].color, color2: CASA[c].color, iniciales: CASA[c].glifo }} casa={c} baldosa tamano={32} />}
              titulo={t(`learn_g1_${c}_t`)}
              subtitulo={t(`learn_g1_${c}_d`)}
            />
          ))}
        </View>
        <Text style={[styles.mini, { color: color.muted }]}>{t("learn_g1_casa_nota")}</Text>
      </View>
    );
  }

  if (clave === "g2") {
    return <G2 mercado={mercado} />;
  }

  if (clave === "g3") {
    return (
      <View style={styles.cuerpo}>
        {ciclo ? (
          <View>
            <FilaPlana primera fuerte titulo={t("learn_g3_escaneo_t")} subtitulo={t("learn_g3_escaneo_d")} />
            <FilaPlana fuerte titulo={t("learn_g3_cierre_t")} subtitulo={t("learn_g3_cierre_d")} />
            <FilaPlana
              fuerte
              titulo={t("learn_g3_corte_t")}
              subtitulo={t("learn_g3_corte_d")}
              final={<Text style={{ color: color.ink, fontWeight: "600", fontSize: 15 }}>{new Date(ciclo.corte).toLocaleString(idioma === "en" ? "en-GB" : "es-ES", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</Text>}
            />
            <FilaPlana fuerte titulo={t("learn_g3_cambios_t")} subtitulo={t("learn_g3_cambios_d")} />
            <FilaPlana fuerte titulo={t("learn_g3_apertura_t")} subtitulo={t("learn_g3_apertura_d")} />
          </View>
        ) : null}
        <Text style={[styles.mini, { color: color.muted }]}>{t("learn_g3_ventana")}</Text>
        {seccion("learn_g3_porque_t", "learn_g3_porque_d")}
      </View>
    );
  }

  return (
    <View style={styles.cuerpo}>
      {seccion("learn_g4_rent_t", "learn_g4_rent_d")}
      {ciclo ? (
        <View style={styles.bloque}>
          <Subtitulo>{t("learn_g4_puntos_t")}</Subtitulo>
          <Parrafo>{t("learn_g4_puntos_intro")}</Parrafo>
          <View style={styles.chips}>
            <Chip texto={String(ciclo.puntos.pierde)} tono="mal" />
            <Chip texto={String(ciclo.puntos.empata)} tono="neutro" />
            <Chip texto={String(ciclo.puntos.gana)} tono="bien" />
          </View>
          <View style={styles.extremos}>
            <Text style={[styles.mini, { color: color.muted }]}>{t("learn_g4_peor")}</Text>
            <Text style={[styles.mini, { color: color.muted }]}>{t("learn_g4_mejor")}</Text>
          </View>
          <Rico texto={t("learn_g4_puntos_d", { banda: ciclo.puntos.banda, gana: ciclo.puntos.gana, empata: ciclo.puntos.empata, pierde: ciclo.puntos.pierde })} />
        </View>
      ) : null}
      {seccion("learn_g4_jornadas_t", "learn_g4_jornadas_d")}
      <Text style={[styles.mini, { color: color.muted }]}>{t("learn_g4_provisional")}</Text>
    </View>
  );
}

function Chip({ texto, tono }: { texto: string; tono: "bien" | "mal" | "neutro" }) {
  const { color } = useTema();
  const fondo = tono === "bien" ? color.goodBg : tono === "mal" ? color.badBg : color.surface2;
  const tinta = tono === "bien" ? color.good : tono === "mal" ? color.bad : color.ink;
  return (
    <View style={[styles.chip, { backgroundColor: fondo }]}>
      <Text style={[styles.chipTexto, { color: tinta }]}>{texto}</Text>
    </View>
  );
}

/** Cómo leer el ROE: el deslizador enseña cuántas empresas pasan con cada umbral, con la foto de hoy. */
function G2({ mercado }: { mercado: MercadoAprender | null }) {
  const t = useTranslations();
  const { color } = useTema();
  const minimo = mercado?.roe.minimo ?? 0;
  const maximo = mercado?.roe.maximo ?? 100;
  const paso = mercado?.roe.paso ?? 1;
  const defecto = mercado?.roe.defecto ?? 10;
  const [umbral, setUmbral] = useState(defecto);
  const pasan = mercado ? pasanConRoe(mercado, umbral) : null;
  return (
    <View style={styles.cuerpo}>
      {mercado && mercado.total > 0 ? (
        <View style={[styles.simulador, { backgroundColor: color.surface }]}>
          <Text style={[styles.mini, { color: color.muted, fontWeight: "600" }]}>{t("learn_g2_regla")}</Text>
          <Text style={[styles.cifra, { color: color.ink }]}>{t("learn_g2_valor", { umbral })}</Text>
          <Deslizador etiqueta={t("learn_g2_deslizador_aria")} min={minimo} max={maximo} paso={paso} valor={umbral} alCambiar={setUmbral} />
          <Text style={[styles.cifraPeq, { color: color.ink }]}>{pasan ?? ""}</Text>
          <Text style={[styles.mini, { color: color.ink2 }]}>{t("learn_g2_pasan", { umbral, total: mercado.total })}</Text>
          <Text style={[styles.mini, { color: color.muted }]}>{t("learn_g2_fuente")}</Text>
        </View>
      ) : null}
      {(["idea", "reglas", "criterios", "cartera", "revisar"] as const).map((p, i) => (
        <View key={p} style={styles.bloque}>
          <Subtitulo>{`${i + 1}. ${t(`learn_g2_${p}_t`)}`}</Subtitulo>
          <Parrafo>{t(`learn_g2_${p}_d`)}</Parrafo>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { marginTop: 4 },
  radio: { width: 24, height: 24, borderRadius: 12 },
  hora: { fontWeight: "700", fontSize: 17, fontVariant: ["tabular-nums"] },
  mini: { fontSize: 13, lineHeight: 18 },
  cta: { marginTop: 12 },
  cuerpo: { gap: 12 },
  bloque: { gap: 6 },
  chips: { flexDirection: "row", gap: 8 },
  chip: { minWidth: 52, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 12, alignItems: "center" },
  chipTexto: { fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"] },
  extremos: { flexDirection: "row", justifyContent: "space-between", maxWidth: 200 },
  simulador: { borderRadius: 16, padding: 16, gap: 8 },
  cifra: { fontSize: 26, fontWeight: "700", fontVariant: ["tabular-nums"] },
  cifraPeq: { fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
