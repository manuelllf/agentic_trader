import { Fragment } from "react";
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

/** Manifiesto editable con cada regla subrayada en petróleo y «Añadir regla» al final (maqueta `.mani`). */
export function ManifiestoEditable({ reglas, catalogo, nombres, alTocarRegla, alAnadirRegla }: Props) {
  const t = useTranslations();
  const idioma: IdiomaFrase = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();

  const frases = reglas.map((r) => {
    const def = catalogo.reglas.find((c) => c.clave === r.clave);
    if (!def) return r.clave;
    return fraseRegla(def, r, catalogo.sectores, nombres, idioma);
  });

  const nexoFinal = (siguiente: string) => {
    if (idioma === "en") return " and ";
    return /^(i|hi(?!e))/i.test(siguiente) ? " e " : " y ";
  };

  // Android no pinta el subrayado de color de un texto anidado: allí va palabra a palabra, con su línea debajo.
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
          const palabras = z.texto.split(" ");
          const cola = z.regla === undefined ? "" : z.regla === frases.length - 1 ? "." : z.regla < frases.length - 2 ? "," : "";
          return palabras.map((p, k) => {
            const ultima = k === palabras.length - 1;
            const tocable = z.regla !== undefined || z.anadir;
            const texto = (
              <Text style={[styles.mani, styles.palabra, tocable && styles.anadir, { color: z.anadir ? color.accent : z.regla !== undefined ? color.ink : color.ink2 }]}>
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
                    style={z.regla !== undefined && [styles.subrayada, { borderBottomColor: color.accent }]}
                  >
                    {texto}
                  </Pressable>
                ) : texto}
                {ultima ? <Text style={[styles.mani, styles.palabra, { color: color.ink2 }]}>{`${cola} `}</Text> : null}
              </View>
            );
          });
        })}
      </View>
    );
  }

  return (
    <Text style={[styles.mani, { color: color.ink2 }]}>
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
              style={[
                styles.regla,
                { color: color.ink, textDecorationColor: color.accent },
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
        style={[styles.anadir, { color: color.accent }]}
      >
        {t("app_crear_anadir_regla")}
      </Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  mani: { fontSize: 25, lineHeight: 36, fontWeight: "600", letterSpacing: -0.35 },
  regla: { fontWeight: "700", textDecorationLine: "underline" },
  anadir: { fontWeight: "700" },
  linea: { flexDirection: "row", flexWrap: "wrap", rowGap: 4 },
  hueco: { flexDirection: "row" },
  palabra: { lineHeight: 30 },
  subrayada: { borderBottomWidth: 2.5 },
});
