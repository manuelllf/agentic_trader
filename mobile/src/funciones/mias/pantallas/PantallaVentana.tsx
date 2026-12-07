import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { porcentaje } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Vacio } from "@/compartido/ui/Vacio";
import { useExcluirEmpresa, useRecuperarEmpresa, useVolverFormacion } from "@/compartido/liga/estrategias";
import { useMisEstrategias } from "../consultas/estrategias";
import { useVentanas } from "../consultas/ventana";

/** Ventana de cambios (maqueta R26): cambiar y recuperar empresas hasta el cierre. */
export function PantallaVentana({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const aviso = useToast();
  const { color } = useTema();
  const ventanas = useVentanas(true);
  const mias = useMisEstrategias(true);
  const excluir = useExcluirEmpresa();
  const recuperar = useRecuperarEmpresa();
  const volver = useVolverFormacion();

  const nombre = mias.data?.find((e) => e.id === id)?.nombre ?? "";
  const v = ventanas.data?.find((x) => x.estrategia_id === id);
  const fallo = () => aviso.mostrar({ texto: t("system_operation_failed") });
  const etiquetaLocale = locale === "en" ? "en-US" : "es-ES";
  const cierra = v
    ? new Date(v.cierra).toLocaleString(etiquetaLocale, { weekday: "long", hour: "2-digit", minute: "2-digit" })
    : "";
  const tituloBarra = nombre ? t("app_ventana_titulo", { nombre }) : t("app_ficha_ventana_h");

  if (ventanas.isPending || mias.isPending) {
    return (
      <PaginaDetalle titulo="">
        <Esqueleto alto={34} ancho="75%" />
        <Esqueleto alto={44} ancho="100%" />
        <Esqueleto alto={62} ancho="100%" />
        <Esqueleto alto={62} ancho="100%" />
        <Esqueleto alto={62} ancho="100%" />
      </PaginaDetalle>
    );
  }

  if (ventanas.isError) {
    return (
      <PaginaDetalle titulo={tituloBarra}>
        <Vacio titulo={t("app_ficha_ventana_error")} />
        <Boton secundario texto={t("app_volver")} onPress={() => router.back()} />
      </PaginaDetalle>
    );
  }

  if (!v) {
    return (
      <PaginaDetalle titulo={tituloBarra}>
        <Vacio titulo={t("app_ventana_sin_t")} texto={t("app_ventana_sin_d")} />
        <Boton secundario texto={t("app_volver")} onPress={() => router.back()} />
      </PaginaDetalle>
    );
  }

  const formando = v.fase === "formando";
  const cambiable = v.fase === "cambios";
  const quitadas = v.quitadas ?? [];
  const cartera = v.cartera ?? [];
  const motivos = v.motivos ?? {};
  const deshacible = quitadas.length > 0;

  return (
    <PaginaDetalle titulo={tituloBarra} tituloAlBajar>
      <View style={styles.cabeza}>
        <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
          {formando ? t("app_ventana_formando_t") : cambiable ? t("app_ficha_ventana_h") : tituloBarra}
        </Text>
        <Text style={[styles.desc, { color: color.ink2 }]}>
          {formando
            ? t("app_ventana_formando_d")
            : cambiable
              ? t("app_ficha_ventana_d", { cierra })
              : t("app_ventana_siguiente_d")}
        </Text>
      </View>

      {formando && (
        <View style={styles.esqueletos}>
          <Esqueleto alto={60} ancho="100%" />
          <Esqueleto alto={60} ancho="100%" />
          <Esqueleto alto={60} ancho="100%" />
        </View>
      )}

      {!formando && cartera.length > 0 && (
        <View>
          {cartera.map((f, i) => {
            const pesoNum = f.peso != null ? Number(f.peso) : null;
            const decimales = pesoNum != null && Number.isInteger(pesoNum) ? 0 : 1;
            const pesoTxt = pesoNum != null && Number.isFinite(pesoNum)
              ? porcentaje(pesoNum, decimales, locale).replace(/^\+/, "")
              : null;
            const nombreCorto = f.corto || f.nombre || f.ticker;
            const sub = motivos[f.ticker] || f.sector || f.ticker;
            return (
              <View key={f.ticker} style={[styles.fila, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
                <View style={styles.ladoIzq}>
                  <Text numberOfLines={1} style={[styles.nombre, { color: color.ink }]}>{nombreCorto}</Text>
                  <Text numberOfLines={1} style={[styles.sub, { color: color.muted }]}>{sub}</Text>
                </View>
                {pesoTxt ? <Text style={[styles.peso, { color: color.muted }]}>{pesoTxt}</Text> : null}
                {cambiable && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${t("app_ficha_ventana_cambiar")} ${nombreCorto}`}
                    onPress={() => excluir.mutate({ id, ticker: f.ticker }, { onError: fallo })}
                    hitSlop={6}
                    style={styles.botonAccion}
                  >
                    <Text style={[styles.accion, { color: color.accent }]}>{t("app_ficha_ventana_cambiar")}</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      )}

      {quitadas.length > 0 && (
        <View style={styles.bloqueQuitadas}>
          <View style={styles.secCab}>
            <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
              {t("app_ficha_quitadas_por_ti")}
            </Text>
            {cambiable && deshacible && (
              <Pressable
                accessibilityRole="button"
                onPress={() => volver.mutate(id, { onError: fallo })}
                hitSlop={8}
                style={styles.botonAccion}
              >
                <Text style={[styles.accion, { color: color.accent }]}>{t("app_ficha_ventana_deshacer")}</Text>
              </Pressable>
            )}
          </View>
          {quitadas.map((q, i) => {
            const nombreCorto = q.corto || q.nombre || q.ticker;
            const sub = motivos[q.ticker] || q.ticker;
            return (
              <View key={q.ticker} style={[styles.fila, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
                <View style={styles.ladoIzq}>
                  <Text numberOfLines={1} style={[styles.nombre, { color: color.ink }]}>{nombreCorto}</Text>
                  <Text numberOfLines={1} style={[styles.sub, { color: color.muted }]}>{sub}</Text>
                </View>
                {cambiable && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${t("app_ventana_recuperar")} ${nombreCorto}`}
                    onPress={() => recuperar.mutate({ id, ticker: q.ticker }, { onError: fallo })}
                    hitSlop={6}
                    style={styles.botonAccion}
                  >
                    <Text style={[styles.accion, { color: color.accent }]}>{t("app_ventana_recuperar")}</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      )}

      {!formando && !cambiable && (
        <Boton secundario texto={t("app_mias_menu_editar")} onPress={() => router.push(`/editar/${id}`)} />
      )}
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  cabeza: { gap: 10 },
  titulo: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5 },
  desc: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  esqueletos: { gap: 10 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  ladoIzq: { flex: 1, minWidth: 0, gap: 1 },
  nombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  sub: { fontSize: 15, lineHeight: 20 },
  peso: { fontSize: 16, fontVariant: ["tabular-nums"] },
  botonAccion: { minHeight: 44, justifyContent: "center", paddingLeft: 6 },
  accion: { fontSize: 15, fontWeight: "600" },
  bloqueQuitadas: { marginTop: 12 },
  secCab: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 4 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
});
