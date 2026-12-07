import { useState } from "react";
import Svg, { Path } from "react-native-svg";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { EditorEscudo } from "@/compartido/ui/EditorEscudo";
import { Escudo } from "@/compartido/ui/Escudo";
import { Hoja } from "@/compartido/ui/Hoja";
import { Lista } from "@/compartido/ui/Lista";
import { Segmento } from "@/compartido/ui/Segmento";
import type { EscudoValor } from "@/compartido/ui/escudoDatos";
import { cifra, fraseReglas, type Idioma } from "../modelo/receta";
import type { Catalogo, PreviewSeleccion, ReglaElegida } from "../modelo/tipos";
import { Bloque } from "./CarteraViva";

type Props = {
  nombre: string;
  alCambiarNombre: (nombre: string) => void;
  errorNombre: boolean;
  escudo: EscudoValor;
  alCambiarEscudo: (escudo: EscudoValor) => void;
  visibilidad: "privada" | "publicada";
  alCambiarVisibilidad: (v: "privada" | "publicada") => void;
  declara: "si" | "no" | null;
  alCambiarDeclara: (v: "si" | "no") => void;
  previa: PreviewSeleccion | null;
  faltanReglas: boolean;
  catalogo: Catalogo;
  reglas: ReglaElegida[];
};

/** Paso Revisar: nombre, escudo, quién la ve y el embudo que forma la cartera. */
export function PasoRevisar(p: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const [editandoEscudo, setEditandoEscudo] = useState(false);
  const faltaDeclarar = p.visibilidad === "publicada" && !p.declara;
  const total = p.previa?.evaluadas ?? 0;
  const embudo = [
    { n: p.previa?.evaluadas ?? null, clave: "builder_revisar_mercado" },
    { n: p.previa?.cumplen_reglas ?? null, clave: "builder_revisar_cumplen" },
    { n: p.previa?.seleccionadas ?? null, clave: "builder_revisar_entran" },
  ];

  return (
    <View style={{ gap: 18 }}>
      <View style={styles.identidad}>
        <Escudo nombre={p.nombre || "?"} valor={p.escudo} tamano={88} />
        <Pressable accessibilityRole="button" onPress={() => setEditandoEscudo(true)} hitSlop={8}>
          <Text style={{ color: color.accent, fontSize: medidas.infoSize, fontWeight: "600" }}>{t("builder_editar_escudo_corto")}</Text>
        </Pressable>
      </View>

      <View style={{ gap: 6 }}>
        <TextInput
          value={p.nombre}
          onChangeText={p.alCambiarNombre}
          maxLength={28}
          autoCorrect={false}
          placeholder={t("builder_revisar_placeholder")}
          placeholderTextColor={color.muted}
          accessibilityLabel={t("builder_revisar_nombre")}
          style={[
            styles.nombre,
            { color: color.ink, backgroundColor: color.surface, borderRadius: medidas.controlRadius, borderColor: p.errorNombre ? color.bad : "transparent" },
          ]}
        />
        {p.errorNombre ? (
          <Text accessibilityRole="alert" style={{ color: color.bad, fontSize: medidas.infoSize }}>{t("builder_name_required")}</Text>
        ) : null}
      </View>

      <Bloque titulo={t("builder_how_portfolio_formed")}>
        <Text style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20, paddingHorizontal: 4 }}>
          {fraseReglas(p.reglas, p.catalogo, t, idioma)}
        </Text>
        <Lista>
          {embudo.map((e, i) => {
            const ancho = e.n !== null && total ? Math.min(100, Math.max(4, Math.sqrt(e.n / total) * 100)) : 4;
            return (
              <View key={e.clave} style={styles.embudo}>
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={{ color: i === 2 ? color.accent : color.ink, fontSize: medidas.controlFont, fontWeight: "600" }}>{t(e.clave)}</Text>
                  <View style={[styles.barra, { backgroundColor: color.surface2 }]}>
                    <View style={{ width: `${ancho}%`, height: 4, borderRadius: 2, backgroundColor: i === 2 ? color.accent : color.muted }} />
                  </View>
                </View>
                <Text style={{ color: color.ink, fontSize: 17, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{e.n === null ? "–" : cifra(e.n, idioma)}</Text>
              </View>
            );
          })}
        </Lista>
      </Bloque>

      <Bloque titulo={t("builder_who_can_see")}>
        <Lista>
          {(["privada", "publicada"] as const).map((v) => {
            const activa = p.visibilidad === v;
            return (
              <Pressable
                key={v}
                accessibilityRole="radio"
                accessibilityState={{ checked: activa }}
                onPress={() => p.alCambiarVisibilidad(v)}
                style={styles.opcion}
              >
                <View style={styles.opcionTexto}>
                  <Text style={{ color: color.ink, fontSize: medidas.controlFont, fontWeight: "600" }}>
                    {t(v === "privada" ? "builder_result_only" : "builder_revisar_publicada")}
                  </Text>
                  <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 18 }}>
                    {t(v === "privada" ? "builder_result_only_help" : "builder_published_help")}
                  </Text>
                </View>
                <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={activa ? color.accent : color.line2} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="m5 12.5 4.5 4.5L19 7.5" />
                </Svg>
              </Pressable>
            );
          })}
        </Lista>
        {p.visibilidad === "publicada" ? (
          <View style={{ gap: 8, marginTop: 8 }}>
            <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("builder_position_declaration")}</Text>
            <Segmento
              opciones={[{ valor: "si", texto: t("builder_yes") }, { valor: "no", texto: t("builder_no") }] as const}
              valor={p.declara}
              alElegir={p.alCambiarDeclara}
            />
          </View>
        ) : null}
        {faltaDeclarar ? <Text style={{ color: color.bad, fontSize: medidas.infoSize }}>{t("builder_declaration_required")}</Text> : null}
      </Bloque>

      <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 18 }}>{t("builder_no_backtest")}</Text>

      {p.faltanReglas ? (
        <Text accessibilityRole="alert" style={{ color: color.bad, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("builder_rules_required")}</Text>
      ) : null}

      <Hoja visible={editandoEscudo} titulo={t("builder_escudo")} onCerrar={() => setEditandoEscudo(false)}>
        <EditorEscudo nombre={p.nombre} valor={p.escudo} alCambiar={p.alCambiarEscudo} />
      </Hoja>
    </View>
  );
}

const styles = StyleSheet.create({
  embudo: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 10 },
  barra: { height: 4, borderRadius: 2, overflow: "hidden" },
  identidad: { alignItems: "center", gap: 10 },
  nombre: { minHeight: 48, paddingHorizontal: 14, fontSize: 17, borderWidth: 1 },
  opcion: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 10 },
  opcionTexto: { flex: 1, gap: 2 },
});
