import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Hoja } from "@/compartido/ui/Hoja";
import { porcentajeSimple, type Idioma } from "../modelo/receta";
import type { EmpresaElegida } from "../modelo/tipos";

const CRITERIOS = [
  { clave: "negocio", titulo: "builder_fundamentals" },
  { clave: "precio", titulo: "builder_valuation" },
  { clave: "deuda", titulo: "builder_financial_strength" },
  { clave: "pronto", titulo: "builder_near_term_catalyst" },
] as const;

type Props = {
  empresa: EmpresaElegida | undefined;
  sectores: Record<string, string>;
  alCambiar: (ticker: string, nombre: string) => void;
  alCerrar: () => void;
};

/** Hoja de una empresa en la cartera del Estudio: peso, sector, sus notas y cambio (maqueta HOJ.emp). */
export function HojaEmpresaEstudio({ empresa, sectores, alCambiar, alCerrar }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();

  const nombre = empresa?.corto ?? empresa?.nombre ?? empresa?.ticker ?? "";
  const sector = empresa?.sector ? (sectores[empresa.sector] ?? empresa.sector) : t("builder_no_sector");

  return (
    <Hoja visible={empresa !== undefined} titulo={nombre} onCerrar={alCerrar}>
      {empresa ? (
        <View style={{ gap: 16 }}>
          <View>
            <View style={[styles.filaMeta, { borderBottomColor: color.line }]}>
              <Text style={[styles.metaEtiq, { color: color.muted }]}>{t("app_crear_elige_peso")}</Text>
              <Text style={[styles.metaVal, { color: color.ink }]}>{porcentajeSimple(empresa.peso, idioma)}</Text>
            </View>
            <View style={styles.filaMeta}>
              <Text style={[styles.metaEtiq, { color: color.muted }]}>{t("builder_grupo_sectores")}</Text>
              <Text style={[styles.metaVal, { color: color.ink }]}>{sector}</Text>
            </View>
          </View>

          {empresa.notas ? (
            <View style={{ gap: 8 }}>
              <Text accessibilityRole="header" style={[styles.h3, { color: color.ink }]}>
                {t("app_crear_sus_notas")}
              </Text>
              {CRITERIOS.filter((c) => empresa.notas?.[c.clave] != null).map((c) => {
                const v = Math.max(0, Math.min(100, Math.round(empresa.notas?.[c.clave] ?? 0)));
                return (
                  <View key={c.clave} style={styles.filaNota}>
                    <Text style={[styles.notaNum, { color: color.ink }]}>{v}</Text>
                    <View style={[styles.notaBarraFondo, { backgroundColor: color.surface }]}>
                      <View style={[styles.notaBarra, { width: `${v}%`, backgroundColor: color.surface2 }]} />
                      <Text style={[styles.notaEtiq, { color: color.ink2 }]}>{t(c.titulo)}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          <Boton
            secundario
            texto={t("builder_cambiar_por_otra")}
            onPress={() => {
              alCambiar(empresa.ticker, nombre);
              alCerrar();
            }}
          />

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              alCerrar();
              router.push("/paginas/como-funciona");
            }}
            style={({ pressed }) => [styles.enlace, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("app_crear_como_notas")}</Text>
          </Pressable>
        </View>
      ) : null}
    </Hoja>
  );
}

const styles = StyleSheet.create({
  filaMeta: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  metaEtiq: { fontSize: 15 },
  metaVal: { fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] },
  h3: { fontSize: 18, fontWeight: "700" },
  filaNota: { flexDirection: "row", alignItems: "center", gap: 12 },
  notaNum: { width: 42, textAlign: "right", fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
  notaBarraFondo: { flex: 1, borderRadius: 7, overflow: "hidden", justifyContent: "center", minHeight: 34 },
  notaBarra: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 7 },
  notaEtiq: { paddingHorizontal: 10, paddingVertical: 7, fontSize: 15 },
  enlace: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
});
