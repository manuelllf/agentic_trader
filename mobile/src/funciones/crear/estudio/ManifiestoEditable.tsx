import { Fragment, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { fraseRegla, type IdiomaFrase } from "@/compartido/estrategia/frase";
import { useTema } from "@/compartido/tema/useTema";
import type { Catalogo, ReglaElegida } from "../modelo/tipos";

type Props = {
  reglas: ReglaElegida[];
  catalogo: Catalogo;
  nombres: Record<string, string>;
  alTocarRegla: (indice: number) => void;
  alAnadirRegla: () => void;
};

/** Acento con alfa para los estados pulsados de las pastillas del manifiesto (tokens hex de 6 dígitos). */
function conAlfa(hex: string, alfa: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alfa})`;
}

/** Manifiesto editable con cada regla en pastilla teñida y «Añadir regla» en contorno (maqueta `.mani`). */
export function ManifiestoEditable({ reglas, catalogo, nombres, alTocarRegla, alAnadirRegla }: Props) {
  const t = useTranslations();
  const idioma: IdiomaFrase = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const [pulsado, setPulsado] = useState<string | null>(null);
  const acento30 = conAlfa(color.accent, 0.3);
  const acento45 = conAlfa(color.accent, 0.45);
  const acento14 = conAlfa(color.accent, 0.14);
  const acento24 = conAlfa(color.accent, 0.24);
  const bordeRegla = conAlfa(color.accent, 0.55);

  const frases = reglas.map((r) => {
    const def = catalogo.reglas.find((c) => c.clave === r.clave);
    if (!def) return r.clave;
    return fraseRegla(def, r, catalogo.sectores, nombres, idioma);
  });

  const nexoFinal = (siguiente: string) => {
    if (idioma === "en") return " and ";
    return /^(i|hi(?!e))/i.test(siguiente) ? " e " : " y ";
  };

  // Un Text anidado no redondea su fondo en Android: allí va palabra a palabra, con las esquinas en los extremos.
  if (Platform.OS === "android") {
    const trozos: { texto: string; regla?: number; anadir?: boolean }[] = [{ texto: t("app_crear_busco_empresas") }];
    if (frases.length === 0) trozos.push({ texto: `${t("app_crear_de_todo_tipo")}.` });
    frases.forEach((texto, i) => {
      if (i > 0 && i === frases.length - 1) trozos.push({ texto: nexoFinal(texto).trim() });
      trozos.push({ texto, regla: i });
    });
    trozos.push({ texto: t("app_crear_anadir_regla"), anadir: true });
    return (
      <View style={styles.linea}>
        {trozos.flatMap((z, i) => {
          if (z.anadir) {
            return [
              <View key={`${i}-anadir`} style={styles.hueco}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={z.texto}
                  onPress={alAnadirRegla}
                  onPressIn={() => setPulsado("anadir")}
                  onPressOut={() => setPulsado(null)}
                  style={({ pressed }) => [
                    styles.anadirPastilla,
                    { borderColor: color.accent, backgroundColor: pressed ? acento24 : acento14 },
                  ]}
                >
                  <Text style={[styles.mani, styles.palabra, styles.anadir, { color: color.accent }]}>{z.texto}</Text>
                </Pressable>
              </View>,
            ];
          }
          const palabras = z.texto.split(" ");
          const cola = z.regla === undefined ? "" : z.regla === frases.length - 1 ? "." : z.regla < frases.length - 2 ? "," : "";
          return palabras.map((p, k) => {
            const ultima = k === palabras.length - 1;
            const tocable = z.regla !== undefined || z.anadir;
            const texto = (
              <Text style={[styles.mani, styles.palabra, tocable && styles.anadir, { color: z.anadir ? color.accent : z.regla !== undefined ? color.ink : color.muted }]}>
                {ultima ? p : `${p} `}
              </Text>
            );
            return (
              <View key={`${i}-${k}`} style={styles.hueco}>
                {tocable ? (
                  <Pressable
                    accessible={k === 0}
                    importantForAccessibility={k === 0 ? "yes" : "no"}
                    accessibilityRole="button"
                    accessibilityLabel={z.texto}
                    onPress={() => (z.anadir ? alAnadirRegla() : alTocarRegla(z.regla ?? 0))}
                    onPressIn={() => setPulsado(`r${z.regla ?? 0}`)}
                    onPressOut={() => setPulsado(null)}
                    style={({ pressed }) => [
                      z.regla !== undefined && styles.pastilla,
                      z.regla !== undefined && k === 0 && styles.pastillaInicio,
                      z.regla !== undefined && ultima && styles.pastillaFin,
                      z.regla !== undefined && {
                        borderColor: bordeRegla,
                        backgroundColor: pressed || pulsado === `r${z.regla}` ? acento45 : acento30,
                      },
                    ]}
                  >
                    {texto}
                  </Pressable>
                ) : texto}
                {ultima ? <Text style={[styles.mani, styles.palabra, { color: color.muted }]}>{`${cola} `}</Text> : null}
              </View>
            );
          });
        })}
      </View>
    );
  }

  return (
    <Text style={[styles.mani, { color: color.muted }]}>
      {t("app_crear_busco_empresas")}{" "}
      {frases.length === 0 ? (
        t("app_crear_de_todo_tipo")
      ) : (
        frases.map((texto, i) => (
          <Fragment key={`${reglas[i]?.clave}-${i}`}>
            {i > 0 ? (i === frases.length - 1 ? nexoFinal(texto) : ", ") : null}
            <Text
              accessibilityRole="button"
              onPress={() => alTocarRegla(i)}
              onPressIn={() => setPulsado(`r${i}`)}
              onPressOut={() => setPulsado(null)}
              style={[
                styles.regla,
                {
                  color: color.ink,
                  borderColor: bordeRegla,
                  backgroundColor: pulsado === `r${i}` ? acento45 : acento30,
                },
              ]}
            >
              {texto}
            </Text>
          </Fragment>
        ))
      )}
      {". "}
      <Text
        accessibilityRole="button"
        onPress={alAnadirRegla}
        onPressIn={() => setPulsado("anadir")}
        onPressOut={() => setPulsado(null)}
        style={[
          styles.anadir,
          styles.anadirPastilla,
          {
            color: color.accent,
            borderColor: color.accent,
            backgroundColor: pulsado === "anadir" ? acento24 : acento14,
          },
        ]}
      >
        {t("app_crear_anadir_regla")}
      </Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  mani: { fontSize: 25, lineHeight: 36, fontWeight: "400", letterSpacing: -0.35 },
  regla: {
    fontWeight: "700", borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 3, marginHorizontal: 1,
  },
  anadir: { fontWeight: "700" },
  anadirPastilla: { borderRadius: 999, borderWidth: 1.5, paddingHorizontal: 10, paddingVertical: 3 },
  linea: { flexDirection: "row", flexWrap: "wrap", rowGap: 4 },
  hueco: { flexDirection: "row" },
  palabra: { lineHeight: 30 },
  pastilla: { borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 3 },
  pastillaInicio: { borderLeftWidth: 1, borderTopLeftRadius: 999, borderBottomLeftRadius: 999, paddingLeft: 10 },
  pastillaFin: { borderRightWidth: 1, borderTopRightRadius: 999, borderBottomRightRadius: 999, paddingRight: 10 },
});
