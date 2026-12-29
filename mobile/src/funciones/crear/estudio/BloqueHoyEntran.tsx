import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { vistaListaHoy } from "../modelo/cartera";
import { porcentajeSimple, type Idioma } from "../modelo/receta";
import type { EmpresaElegida, PreviewSeleccion } from "../modelo/tipos";

const CRITERIO_CORTO: Record<string, string> = {
  negocio: "builder_nota_corta_negocio",
  precio: "builder_nota_corta_precio",
  deuda: "builder_nota_corta_deuda",
  pronto: "builder_nota_corta_pronto",
};

function mejorCriterio(e: EmpresaElegida): string | null {
  if (e.mejor && CRITERIO_CORTO[e.mejor]) return CRITERIO_CORTO[e.mejor]!;
  if (!e.notas) return null;
  let top: [string, number] | null = null;
  for (const [k, v] of Object.entries(e.notas)) {
    if (v != null && CRITERIO_CORTO[k] && (!top || v > top[1])) top = [k, v];
  }
  return top ? CRITERIO_CORTO[top[0]] ?? null : null;
}

type Props = {
  previa: PreviewSeleccion | null;
  fallo?: boolean;
  nEmpresas: number;
  sectores: Record<string, string>;
  excluidas: string[];
  nombres: Record<string, string>;
  alAbrirEmpresa: (empresa: EmpresaElegida) => void;
  alExcluir: (ticker: string, nombre: string) => void;
  alRecuperar: (ticker: string) => void;
};

/** Bloques «Hoy entran», huecos en caja, aviso de concentración y «Quitadas por ti» (maqueta). */
export function BloqueHoyEntran({
  previa,
  fallo = false,
  nEmpresas,
  sectores,
  excluidas,
  nombres,
  alAbrirEmpresa,
  alExcluir,
  alRecuperar,
}: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const vista = vistaListaHoy(previa, fallo);
  const elegidas = previa?.elegidas ?? [];
  const huecos = elegidas.length > 0 ? Math.max(0, nEmpresas - elegidas.length) : 0;

  // Aviso de concentración: del servidor o si un sector supera el 45 %.
  const avisoConc = previa?.avisos?.find((a) => a.codigo === "concentracion");
  let textoConc: string | null = null;
  if (avisoConc && avisoConc.pct && avisoConc.sector) {
    const secNombre = (sectores[avisoConc.sector] ?? avisoConc.sector).toLowerCase();
    textoConc = t("app_crear_concentracion", { pct: porcentajeSimple(avisoConc.pct, idioma), sector: secNombre });
  } else if (elegidas.length > 0) {
    const porSector: Record<string, number> = {};
    for (const e of elegidas) {
      if (e.sector) porSector[e.sector] = (porSector[e.sector] ?? 0) + Number(e.peso ?? 0);
    }
    const top = Object.entries(porSector).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] > 45) {
      const secNombre = (sectores[top[0]] ?? top[0]).toLowerCase();
      textoConc = t("app_crear_concentracion", { pct: porcentajeSimple(top[1], idioma), sector: secNombre });
    }
  }

  return (
    <View style={styles.bloque}>
      <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
        {t("app_crear_hoy_entran")}
      </Text>

      {vista === "datos" && elegidas.length === 0 ? (
        <Text style={[styles.vacio, { color: color.ink2 }]}>{t("app_crear_ninguna_afloja")}</Text>
      ) : vista === "datos" ? (
        <View>
          {elegidas.map((e, idx) => {
            const nombre = e.corto ?? e.nombre ?? e.ticker;
            const sector = e.sector ? (sectores[e.sector] ?? e.sector) : t("builder_no_sector");
            const destaca = mejorCriterio(e);
            const sub = destaca ? t("app_crear_destaca_en", { sector, criterio: t(destaca) }) : sector;
            return (
              <View
                key={e.ticker}
                style={[
                  styles.fila,
                  idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={() => alAbrirEmpresa(e)}
                  style={({ pressed }) => [styles.info, pressed && { opacity: 0.7 }]}
                >
                  <Text style={[styles.nombre, { color: color.ink }]}>{nombre}</Text>
                  <Text style={[styles.sub, { color: color.muted }]}>{sub}</Text>
                </Pressable>
                <Text style={[styles.peso, { color: color.muted }]}>
                  {porcentajeSimple(e.peso, idioma)}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t("app_crear_cambiar")} ${nombre}`}
                  onPress={() => alExcluir(e.ticker, nombre)}
                  hitSlop={8}
                  style={({ pressed }) => [styles.accion, pressed && { opacity: 0.65 }]}
                >
                  <Text style={[styles.enlace, { color: color.accent }]}>{t("app_crear_cambiar")}</Text>
                </Pressable>
              </View>
            );
          })}

          {huecos > 0 ? (
            <View style={[styles.fila, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
              <Text style={[styles.nombre, { color: color.muted }]}>
                {t("app_crear_huecos_en_caja", { count: huecos })}
              </Text>
            </View>
          ) : null}
        </View>
      ) : vista === "error" ? (
        <Text accessibilityRole="alert" style={[styles.vacio, { color: color.bad }]}>
          {t("app_error_generico")}
        </Text>
      ) : (
        <View accessible accessibilityLabel={t("common_cargando")} style={{ marginTop: 6 }}>
          <Esqueleto alto={62} ancho="100%" radio={16} />
        </View>
      )}

      {textoConc ? <Text style={[styles.conc, { color: color.muted }]}>{textoConc}</Text> : null}

      {excluidas.length > 0 ? (
        <View style={styles.quitadas}>
          <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
            {t("app_crear_quitadas_por_ti")}
          </Text>
          {excluidas.map((ticker, idx) => (
            <View
              key={ticker}
              style={[
                styles.filaCorta,
                idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
              ]}
            >
              <Text style={[styles.quitadaNombre, { color: color.ink }]}>{nombres[ticker] ?? ticker}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => alRecuperar(ticker)}
                hitSlop={8}
                style={({ pressed }) => [styles.accion, pressed && { opacity: 0.65 }]}
              >
                <Text style={[styles.enlace, { color: color.accent }]}>{t("app_crear_recuperar")}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { marginTop: 28 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2, marginBottom: 6 },
  vacio: { fontSize: 17, lineHeight: 24, marginTop: 6 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  filaCorta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48, paddingVertical: 6 },
  info: { flex: 1, gap: 2 },
  nombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  quitadaNombre: { fontSize: 17, lineHeight: 22, flex: 1 },
  sub: { fontSize: 15, lineHeight: 20 },
  peso: { fontSize: 16, fontVariant: ["tabular-nums"] },
  accion: { minHeight: 44, justifyContent: "center", paddingLeft: 4 },
  enlace: { fontSize: 15, fontWeight: "600" },
  conc: { fontSize: 15, lineHeight: 21, marginTop: 8 },
  quitadas: { marginTop: 26 },
});
