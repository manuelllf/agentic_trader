import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { porcentaje } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Pie } from "@/compartido/ui/Pie";
import { filasVisibles, hayPlegable } from "../modelo/aportes";
import type { AportesFicha as Aportes } from "../modelo/tipos";

const MENOS = "−";

const puntos = (v: number, locale: "es" | "en") => {
  const cifra = new Intl.NumberFormat(locale === "en" ? "en-US" : "es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(v));
  return `${v < 0 ? MENOS : "+"}${cifra}`;
};

/** Qué sumó o restó cada empresa en la última jornada: aporte = peso × lo que rindió la empresa. */
export function AportesFicha({ aportes, nombres, locale }: { aportes: Aportes | null | undefined; nombres: Record<string, string>; locale: "es" | "en" }) {
  const t = useTranslations();
  const { color } = useTema();
  const [todas, setTodas] = useState(false);
  if (!aportes || aportes.filas.length === 0) return null;

  const { filas } = aportes;
  const mayor = Math.max(...filas.map((f) => Math.abs(f.aporte)), 0.0001);

  return (
    <View style={styles.raiz}>
      <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
        {t(aportes.oficial ? "app_ficha_aportes_h" : "app_ficha_aportes_h_curso")}
      </Text>
      <Text style={[styles.mini, { color: color.muted }]}>{t("app_ficha_aportes_sub", { round: aportes.numero })}</Text>
      <View style={styles.lista}>
        {filasVisibles(filas, todas).map((f, idx) => {
          const tono = f.aporte < 0 ? color.bad : color.good;
          return (
            <View key={f.ticker} style={[styles.fila, idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
              <View style={styles.izq}>
                <Text style={[styles.titulo, { color: color.ink }]}>{nombres[f.ticker] ?? f.ticker}</Text>
                <Text style={[styles.sub, { color: color.muted }]}>
                  {t("app_ficha_aportes_fila", { peso: porcentaje(f.peso, 1, locale).replace(/^\+/, ""), rent: porcentaje(f.rentabilidad, 1, locale) })}
                </Text>
              </View>
              <View style={styles.der}>
                <Text style={[styles.aporte, { color: tono }]}>{puntos(f.aporte, locale)}</Text>
                <View style={[styles.pista, { backgroundColor: color.surface2 }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <View style={[styles.centro, { backgroundColor: color.line2 }]} />
                  <View
                    style={[
                      styles.barra,
                      { backgroundColor: tono, width: `${(Math.abs(f.aporte) / mayor) * 50}%` },
                      f.aporte < 0 ? { right: "50%" } : { left: "50%" },
                    ]}
                  />
                </View>
              </View>
            </View>
          );
        })}
      </View>
      <View style={[styles.suma, { borderTopColor: color.line2 }]}>
        <Text style={[styles.sumaTexto, { color: color.ink }]}>{t("app_ficha_aportes_suma", { count: filas.length })}</Text>
        <Text style={[styles.sumaTexto, { color: color.ink }]}>{porcentaje(aportes.rentabilidad, 1, locale)}</Text>
      </View>
      {hayPlegable(filas.length) && (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: todas }} onPress={() => setTodas((v) => !v)} hitSlop={8} style={styles.ver}>
          <Text style={[styles.enlace, { color: color.accent }]}>{t(todas ? "app_ficha_aportes_menos" : "app_ficha_aportes_ver", { count: filas.length })}</Text>
        </Pressable>
      )}
      <Pie>{`${t("app_ficha_aportes_pie")}${aportes.oficial ? "" : ` ${t("app_ficha_aportes_provisional")}`}`}</Pie>
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { gap: 4 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
  mini: { fontSize: 13, lineHeight: 18 },
  lista: { marginTop: 4 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  izq: { flex: 1, minWidth: 0, gap: 1 },
  titulo: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  sub: { fontSize: 15, lineHeight: 20 },
  der: { width: 96, alignItems: "flex-end", gap: 6 },
  aporte: { fontSize: 17, lineHeight: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
  pista: { width: "100%", height: 6, borderRadius: 3, overflow: "hidden" },
  centro: { position: "absolute", left: "50%", top: 0, bottom: 0, width: 1 },
  barra: { position: "absolute", top: 0, bottom: 0, borderRadius: 3 },
  suma: { flexDirection: "row", justifyContent: "space-between", paddingTop: 10, marginTop: 2, borderTopWidth: StyleSheet.hairlineWidth },
  sumaTexto: { fontSize: 17, lineHeight: 22, fontWeight: "700" },
  ver: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  enlace: { fontSize: 15, fontWeight: "600" },
});
