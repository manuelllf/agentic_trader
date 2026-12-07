import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { Hoja } from "@/compartido/ui/Hoja";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { Lista } from "@/compartido/ui/Lista";
import { Bloque } from "./CarteraViva";
import { useConvertirFrase, useEnviarIntencion } from "../consultas/crear";
import { valorRegla, type Idioma } from "../modelo/receta";
import type { Catalogo, EstiloCatalogo, Mercado, ReglaElegida } from "../modelo/tipos";

type PropuestaIa = {
  reglas: { clave: string; params: Record<string, unknown> }[];
  interpretacion: { intencion: string; tipo: "exacta" | "aproximada" | "no_disponible"; motivo: string }[];
  quedan: number;
};

const MARCAS: Record<PropuestaIa["interpretacion"][number]["tipo"], string> = {
  exacta: "✓",
  aproximada: "≈",
  no_disponible: "-",
};

type Props = {
  idea: string;
  alCambiar: (idea: string) => void;
  catalogo: Catalogo;
  mercado: Mercado | null;
  reglas: ReglaElegida[];
  estrategiaId?: string;
  alUsarPropuesta: (reglas: ReglaElegida[]) => void;
  alEmpezarCon: (estilo: EstiloCatalogo) => void;
  alEmpezarDeCero: () => void;
};

/** Paso Idea: lo que quieres en tu estrategia, con tus palabras, propuesta IA o un estilo ya armado. */
export function PasoIdea({ idea, alCambiar, catalogo, mercado, reglas, estrategiaId, alUsarPropuesta, alEmpezarCon, alEmpezarDeCero }: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const [estilo, setEstilo] = useState<string | null>(null);
  const [propuesta, setPropuesta] = useState<PropuestaIa | null>(null);
  const [quedan, setQuedan] = useState<number | null>(null);
  const [errorPropuesta, setErrorPropuesta] = useState<string | null>(null);
  const [intencionAbierta, setIntencionAbierta] = useState(false);
  const [intencion, setIntencion] = useState("");
  const [errorIntencion, setErrorIntencion] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const convertir = useConvertirFrase();
  const enviarIntencion = useEnviarIntencion();
  const elegido = catalogo.estilos.find((e) => e.clave === estilo);
  const pasan = (clave: string) => mercado?.estilos[clave]?.pasan;

  const proponer = () => {
    if (!idea.trim() || convertir.isPending || quedan === 0) return;
    setErrorPropuesta(null);
    setPropuesta(null);
    convertir.mutate(
      { frase: idea.trim(), estrategiaId },
      {
        onSuccess: (r) => {
          const interp = (r.interpretacion ?? []) as PropuestaIa["interpretacion"];
          setPropuesta({ reglas: r.reglas as PropuestaIa["reglas"], interpretacion: interp, quedan: r.quedan });
          setQuedan(r.quedan);
        },
        onError: () => setErrorPropuesta(t("builder_idea_error")),
      },
    );
  };

  const usarPropuesta = () => {
    if (!propuesta) return;
    const nuevas = propuesta.reglas
      .filter((r) => catalogo.reglas.some((c) => c.clave === r.clave) && !reglas.some((e) => e.clave === r.clave))
      .map((r) => ({ clave: r.clave, params: r.params ?? {} }));
    alUsarPropuesta([...reglas, ...nuevas]);
  };

  return (
    <View style={{ gap: 18 }}>
      <TextInput
        value={idea}
        onChangeText={(texto) => {
          alCambiar(texto);
          setPropuesta(null);
          setErrorPropuesta(null);
        }}
        multiline
        maxLength={300}
        editable={!convertir.isPending}
        textAlignVertical="top"
        placeholder={t("builder_idea_placeholder")}
        placeholderTextColor={color.muted}
        accessibilityLabel={t("builder_idea_palabras")}
        style={[styles.caja, { color: color.ink, backgroundColor: color.surface, borderRadius: medidas.controlRadius }]}
      />

      <View style={styles.filaAccion}>
        <View style={{ alignSelf: "flex-start" }}>
          <Boton
            pastilla
            texto={t(convertir.isPending ? "builder_idea_proponiendo" : "builder_idea_proponer")}
            deshabilitado={convertir.isPending || !idea.trim() || quedan === 0}
            onPress={proponer}
          />
        </View>
        {quedan !== null ? (
          <Text accessibilityRole="text" style={{ color: color.muted, fontSize: 13 }}>
            {t("builder_idea_quedan", { count: Math.max(0, quedan) })}
          </Text>
        ) : null}
      </View>

      {errorPropuesta ? <Mensaje texto={errorPropuesta} /> : null}

      {convertir.isPending ? (
        <View style={{ gap: 10 }}>
          <Esqueleto alto={46} ancho="100%" />
          <Esqueleto alto={46} ancho="100%" />
        </View>
      ) : null}

      {propuesta && !convertir.isPending ? (
        <Bloque titulo={t("builder_idea_entendido")}>
          <Lista>
            {propuesta.interpretacion.map((item, i) => (
              <Fila
                key={`${item.intencion}-${i}`}
                inicio={
                  <View
                    style={[
                      styles.marca,
                      {
                        backgroundColor:
                          item.tipo === "exacta" ? color.goodBg : item.tipo === "aproximada" ? color.accentBg : color.surface2,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: item.tipo === "exacta" ? color.good : item.tipo === "aproximada" ? color.accent : color.muted,
                        fontSize: 13,
                        fontWeight: "700",
                      }}
                    >
                      {MARCAS[item.tipo]}
                    </Text>
                  </View>
                }
                titulo={item.intencion}
                subtitulo={item.motivo}
              />
            ))}
          </Lista>
          <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18 }}>{t("builder_idea_leyenda")}</Text>
          {propuesta.reglas.length > 0 ? (
            <Boton secundario texto={t("builder_idea_usar")} onPress={usarPropuesta} />
          ) : null}
        </Bloque>
      ) : null}

      <Bloque titulo={t("builder_idea_estilos")} derecha={t("builder_idea_pasan_hoy")}>
        <Lista>
          {catalogo.estilos.map((e, i) => {
            const n = pasan(e.clave);
            return (
              <Fila
                key={e.clave}
                fuerte
                inicio={<IconoEstilo indice={i} />}
                titulo={t(`builder_style_${e.clave}_titulo`)}
                subtitulo={t(`builder_style_${e.clave}_descripcion`)}
                final={
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    {n !== undefined ? <Text style={{ color: color.ink, fontSize: 17, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{n}</Text> : null}
                    <Chevron />
                  </View>
                }
                alPulsar={() => setEstilo(e.clave)}
              />
            );
          })}
          <Fila titulo={t("builder_idea_cero")} tinta={color.accent} alPulsar={alEmpezarDeCero} />
        </Lista>
      </Bloque>

      <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("builder_continue_manual")}</Text>

      <View style={{ gap: 8, alignItems: "center" }}>
        <Pressable accessibilityRole="button" onPress={() => { setIntencionAbierta(true); setErrorIntencion(null); }} hitSlop={8} style={styles.enlace}>
          <Text style={{ color: color.accent, fontSize: medidas.infoSize, fontWeight: "600" }}>{t("builder_intencion_abrir")}</Text>
        </Pressable>
        {aviso ? <Text accessibilityRole="status" style={{ color: color.muted, fontSize: medidas.infoSize }}>{aviso}</Text> : null}
      </View>

      <Hoja
        visible={intencionAbierta}
        titulo={t("builder_intencion_titulo")}
        accion={t("builder_cancelar")}
        onCerrar={() => { setIntencionAbierta(false); setIntencion(""); setErrorIntencion(null); }}
      >
        <View style={{ gap: 10 }}>
          <TextInput
            value={intencion}
            onChangeText={setIntencion}
            multiline
            maxLength={160}
            editable={!enviarIntencion.isPending}
            textAlignVertical="top"
            placeholder={t("builder_intencion_ejemplo")}
            placeholderTextColor={color.muted}
            accessibilityLabel={t("builder_intencion_abrir")}
            style={[styles.caja, { color: color.ink, backgroundColor: color.surface, borderRadius: medidas.controlRadius, minHeight: 90 }]}
          />
          <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 18 }}>
            {intencion.length}/160 · {t("builder_intencion_ayuda")}
          </Text>
          <Mensaje texto={errorIntencion} />
          <Boton
            texto={t("builder_intencion_enviar")}
            deshabilitado={enviarIntencion.isPending || !intencion.trim()}
            onPress={() => {
              setErrorIntencion(null);
              enviarIntencion.mutate(intencion.trim(), {
                onSuccess: () => { setIntencion(""); setIntencionAbierta(false); setAviso(t("builder_intencion_ok")); },
                onError: () => setErrorIntencion(t("app_error_generico")),
              });
            }}
          />
        </View>
      </Hoja>

      <Hoja
        visible={elegido !== undefined}
        titulo={elegido ? t(`builder_style_${elegido.clave}_titulo`) : ""}
        accion={t("builder_cancelar")}
        onCerrar={() => setEstilo(null)}
      >
        {elegido ? (
          <View style={{ gap: 14 }}>
            {pasan(elegido.clave) !== undefined ? (
              <View style={{ gap: 2 }}>
                <Text style={{ color: color.ink, fontSize: 26, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{pasan(elegido.clave)}</Text>
                <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>
                  {t("builder_estilo_pasan", { total: mercado?.n ?? 0 })}
                </Text>
              </View>
            ) : null}
            <Bloque titulo={t("builder_estilo_reglas")}>
              <Lista>
                {elegido.reglas.map((r) => {
                  const def = catalogo.reglas.find((c) => c.clave === r.clave);
                  if (!def) return null;
                  return <Fila key={r.clave} titulo={def.titulo} subtitulo={valorRegla(def, r, catalogo.sectores, t, idioma) || undefined} />;
                })}
              </Lista>
            </Bloque>
            <View style={{ gap: 8 }}>
              <Text style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20 }}>
                <Text style={{ fontWeight: "700", color: color.ink }}>{t("builder_idea_mira")} </Text>
                {t(`builder_style_${elegido.clave}_mira`)}
              </Text>
              <Text style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20 }}>
                <Text style={{ fontWeight: "700", color: color.ink }}>{t("builder_idea_cuesta")} </Text>
                {t(`builder_style_${elegido.clave}_cuesta`)}
              </Text>
            </View>
            <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18 }}>{t("builder_estilo_nota")}</Text>
            <Text
              accessibilityRole="button"
              onPress={() => { alEmpezarCon(elegido); setEstilo(null); }}
              style={{ color: color.accent, fontSize: 17, fontWeight: "600", textAlign: "center", paddingVertical: 10 }}
            >
              {t("builder_empezar")}
            </Text>
          </View>
        ) : null}
      </Hoja>
    </View>
  );
}

function IconoEstilo({ indice }: { indice: number }) {
  const { color } = useTema();
  const variantes = [
    { bg: color.accentBg, fg: color.accent, tipo: "balanza" },
    { bg: color.goodBg, fg: color.good, tipo: "tendencia" },
    { bg: color.brassBg, fg: color.brass, tipo: "monedas" },
  ] as const;
  const v = variantes[indice % variantes.length]!;
  return (
    <View style={{ width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: v.bg }}>
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={v.fg} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {v.tipo === "balanza" && <Path d="M12 3v18M5 7h14M6 7l-3 6h6l-3-6zm12 0-3 6h6l-3-6z" />}
        {v.tipo === "tendencia" && <Path d="m3 17 6-6 4 4 8-8M15 7h6v6" />}
        {v.tipo === "monedas" && (
          <>
            <Circle cx={9} cy={12} r={6} />
            <Path d="M15 6.8a6 6 0 1 1 0 10.4" />
          </>
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { minHeight: 110, padding: 14, fontSize: 17, lineHeight: 24 },
  filaAccion: { flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" },
  marca: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  enlace: { minHeight: 44, justifyContent: "center" },
});
