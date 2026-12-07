import { StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Hoja } from "@/compartido/ui/Hoja";
import { cifra, valorRegla, type Idioma } from "../modelo/receta";
import type { Catalogo, EstiloCatalogo, Mercado } from "../modelo/tipos";

type Props = {
  estilo: EstiloCatalogo | undefined;
  catalogo: Catalogo;
  mercado: Mercado | null;
  alEmpezar: (estilo: EstiloCatalogo) => void;
  alCerrar: () => void;
};

/** Hoja didáctica de un estilo: cuántas pasan hoy, reglas, qué mira y qué suele costar (maqueta HOJ.estilo). */
export function HojaEstilo({ estilo, catalogo, mercado, alEmpezar, alCerrar }: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const pasan = estilo ? mercado?.estilos[estilo.clave]?.pasan : undefined;
  const total = mercado?.n ?? 0;

  return (
    <Hoja
      visible={estilo !== undefined}
      titulo={estilo ? t(`builder_style_${estilo.clave}_titulo`) : ""}
      onCerrar={alCerrar}
    >
      {estilo ? (
        <View style={styles.cuerpo}>
          {pasan !== undefined ? (
            <View style={styles.cifra}>
              <Text style={[styles.numero, { color: color.ink }]}>{cifra(pasan, idioma)}</Text>
              <Text style={[styles.cifraSub, { color: color.muted }]}>
                {t("app_crear_estilo_pasan_de", { total: cifra(total, idioma) })}
              </Text>
            </View>
          ) : null}

          <View>
            {estilo.reglas.map((r, idx) => {
              const def = catalogo.reglas.find((c) => c.clave === r.clave);
              if (!def) return null;
              return (
                <View
                  key={r.clave}
                  style={[
                    styles.fila,
                    idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                  ]}
                >
                  <Text style={[styles.filaTitulo, { color: color.ink }]}>{def.titulo}</Text>
                  <Text style={[styles.filaValor, { color: color.muted }]}>
                    {valorRegla(def, r, catalogo.sectores, t, idioma)}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={styles.notas}>
            <Text style={[styles.frase, { color: color.ink2 }]}>
              <Text style={{ fontWeight: "600", color: color.ink }}>{t("app_crear_se_fija_en")} </Text>
              {t(`builder_style_${estilo.clave}_mira`)}
            </Text>
            <Text style={[styles.frase, { color: color.ink2 }]}>
              <Text style={{ fontWeight: "600", color: color.ink }}>{t("app_crear_suele_costar")} </Text>
              {t(`builder_style_${estilo.clave}_cuesta`)}
            </Text>
          </View>

          <View style={{ marginTop: 6 }}>
            <Boton
              pastilla
              texto={t("app_crear_empezar")}
              onPress={() => {
                alEmpezar(estilo);
                alCerrar();
              }}
            />
          </View>
        </View>
      ) : null}
    </Hoja>
  );
}

const styles = StyleSheet.create({
  cuerpo: { gap: 14 },
  cifra: { flexDirection: "row", alignItems: "flex-end", gap: 12 },
  numero: { fontSize: 44, lineHeight: 46, fontWeight: "700", letterSpacing: -1.4, fontVariant: ["tabular-nums"] },
  cifraSub: { fontSize: 15, lineHeight: 19, paddingBottom: 4 },
  fila: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 46, gap: 12, paddingVertical: 8 },
  filaTitulo: { fontSize: 17, flex: 1 },
  filaValor: { fontSize: 16, fontVariant: ["tabular-nums"] },
  notas: { gap: 10 },
  frase: { fontSize: 17, lineHeight: 24 },
});
