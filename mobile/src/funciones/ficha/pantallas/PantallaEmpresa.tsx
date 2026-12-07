import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Pie } from "@/compartido/ui/Pie";
import { Vacio } from "@/compartido/ui/Vacio";
import { useEmpresa, useFicha } from "../consultas/ficha";
import type { EvidenciaFormacion, MercadoFicha, PosicionFicha, RendimientoFicha } from "../modelo/tipos";

const NOTAS = [
  ["negocio", "app_ficha_nota_negocio"],
  ["precio", "app_ficha_nota_precio"],
  ["deuda", "app_ficha_nota_deuda"],
  ["pronto", "app_ficha_nota_pronto"],
] as const;

/** Hoja de empresa (maqueta R24): semana, impacto, datos de posición, sus notas y reglas. */
export function PantallaEmpresa({ id, ticker }: { id: string; ticker: string }) {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const fichaQuery = useFicha(id);
  const ficha = fichaQuery.data ?? null;
  const omega = ficha?.casa === "omega";
  const empresa = useEmpresa(omega ? "" : id, omega ? "" : ticker);

  const posicion = (ficha?.posiciones as PosicionFicha[] | undefined)?.find((p) => p.ticker === ticker);
  const nombreCorto = posicion?.nombre || ficha?.receta?.nombres?.[ticker] || ticker;

  if (fichaQuery.isPending && !ficha) {
    return (
      <PaginaDetalle hoja titulo={ticker}>
        <Esqueleto alto={46} ancho="55%" />
        <Esqueleto alto={140} ancho="100%" />
      </PaginaDetalle>
    );
  }

  if (!ficha && (empresa.isError || !empresa.data)) {
    return (
      <PaginaDetalle hoja titulo={ticker}>
        <Vacio titulo={t("app_ficha_no_disponible")} />
      </PaginaDetalle>
    );
  }

  const etiquetaLocale = locale === "en" ? "en-US" : "es-ES";
  const uno = new Intl.NumberFormat(etiquetaLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dos = new Intl.NumberFormat(etiquetaLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const diaMes = (valor: string) =>
    new Intl.DateTimeFormat(etiquetaLocale, { day: "numeric", month: "short", timeZone: "UTC" })
      .format(new Date(valor))
      .replace(".", "");
  const precioTxt = (v: number | null | undefined) => (v == null ? "-" : `${dos.format(Number(v))}\u00A0$`);

  const mercado = (ficha?.mercado ?? null) as MercadoFicha | null;
  const rendimiento = (ficha?.rendimiento ?? null) as RendimientoFicha | null;
  const evidencia: EvidenciaFormacion | null = omega ? null : (rendimiento?.evidencia ?? null);
  const enEvidencia = evidencia?.posiciones.find((p) => p.ticker === ticker);
  const cotizacion = mercado?.empresas[ticker] ?? null;
  const semana = cotizacion?.rentabilidad ?? null;
  const sp = mercado?.sp500 ?? null;
  const diff = semana != null && sp != null ? semana - sp : null;
  const precio = cotizacion?.precio ?? (omega && posicion?.precio != null ? Number(posicion.precio) : null);
  const compraMedia = rendimiento?.compras?.[ticker] ?? (posicion?.entrada_precio != null ? Number(posicion.entrada_precio) : null);
  const peso = enEvidencia ? Number(enEvidencia.peso) : posicion?.peso != null ? Number(posicion.peso) : null;
  const rend = enEvidencia?.rendimiento;
  const formacion = evidencia?.formacion;
  const impacto = diff != null && peso != null ? (diff * peso) / 100 : null;

  let entro = "-";
  if (omega) {
    entro = posicion?.entrada_dia
      ? t("ficha_entro_omega", {
          date: diaMes(posicion.entrada_dia),
          price: precioTxt(compraMedia),
        })
      : "-";
  } else if (enEvidencia && formacion) {
    entro = t(enEvidencia.origen === "mantenida" ? "ficha_entro_antes" : "ficha_entro_en", {
      round: formacion.jornada_numero,
    });
  }

  const desde = omega
    ? posicion?.retorno == null
      ? "-"
      : porcentaje(Number(posicion.retorno), 1, locale)
    : compraMedia && precio != null
      ? porcentaje((precio / compraMedia - 1) * 100, 1, locale)
    : rend?.estado === "disponible" && rend.rentabilidad_pct != null
      ? rend.sp500_pct != null
        ? t("app_ficha_emp_desde_sp", {
            rent: porcentaje(rend.rentabilidad_pct, 1, locale),
            sp: porcentaje(rend.sp500_pct, 1, locale),
          })
        : porcentaje(rend.rentabilidad_pct, 1, locale)
      : "-";

  const filasDatos: [string, string][] = [
    ...(compraMedia != null ? [[t("app_ficha_emp_compra_media"), precioTxt(compraMedia)] as [string, string]] : []),
    [t("app_ficha_emp_precio"), precioTxt(precio)],
    ...(peso != null ? [[t("app_ficha_emp_peso"), `${uno.format(peso)}\u00A0%`] as [string, string]] : []),
    [t(omega || compraMedia != null ? "app_ficha_emp_desde_compra" : "app_ficha_emp_desde_formacion"), desde],
    [t("app_ficha_emp_entro"), entro],
  ];

  const reglas = enEvidencia?.reglas ?? [];
  const cumplen = reglas.filter((r) => r.cumple === true).length;
  const nota = empresa.data ?? null;
  const notasMap = (nota?.notas ?? null) as Record<string, unknown> | null;
  const colorDif = diff == null ? color.muted : claseSigno(diff) === "up" ? color.good : claseSigno(diff) === "dn" ? color.bad : color.muted;

  return (
    <PaginaDetalle hoja titulo={nombreCorto}>
      {semana != null && (
        <View style={styles.bloqueCifra}>
          <View style={styles.cifra}>
            <Text style={[styles.cifraNum, { color: color.ink }]}>{porcentaje(semana, 1, locale)}</Text>
            <View style={styles.cifraMeta}>
              <Text style={[styles.cifraSub, { color: color.muted }]}>{t("app_ficha_esta_semana")}</Text>
              {diff != null && (
                <Text style={[styles.cifraDif, { color: colorDif }]}>
                  {t("app_ficha_frente_sp_linea", { dif: signo(diff, 1, locale) })}
                </Text>
              )}
            </View>
          </View>
          {impacto != null && peso != null && (
            <Text style={[styles.fraseImpacto, { color: color.ink2 }]}>
              {t.rich(impacto >= 0 ? "app_ficha_emp_impacto_suma" : "app_ficha_emp_impacto_resta", {
                peso: `${uno.format(peso)}\u00A0%`,
                puntos: dos.format(Math.abs(impacto)),
                b: (chunks) => <Text style={{ color: color.ink, fontWeight: "700" }}>{chunks}</Text>,
              })}
            </Text>
          )}
        </View>
      )}

      {ficha && (
        <View style={styles.tabla}>
          {filasDatos.map(([etiqueta, valor], idx) => (
            <View key={etiqueta} style={[styles.filaMet, idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
              <Text style={[styles.metEtiq, { color: color.muted }]}>{etiqueta}</Text>
              <Text style={[styles.metVal, { color: color.ink }]}>{valor}</Text>
            </View>
          ))}
          {omega && posicion?.salida_dia != null && (
            <Pie>
              {t("strategies_omega_exit_line", {
                date: diaMes(posicion.salida_dia),
                price: precioTxt(posicion.salida_precio != null ? Number(posicion.salida_precio) : null),
              })}
            </Pie>
          )}
          {rend && rend.estado === "disponible" && rend.rentabilidad_pct != null
            ? rend.incompleta && <Pie>{t("strategies_evidence_missing_closes")}</Pie>
            : enEvidencia && <Pie>{t("strategies_evidence_no_common_closes")}</Pie>}
        </View>
      )}

      {!omega && (
        <View style={styles.seccion}>
          <Text accessibilityRole="header" style={[styles.h3, { color: color.ink }]}>{t("app_ficha_emp_sus_notas")}</Text>
          {empresa.isPending ? (
            <Esqueleto alto={120} ancho="100%" />
          ) : notasMap ? (
            <>
              <View style={styles.emb}>
                {NOTAS.map(([clave, claveTexto]) => {
                  const n = Math.max(0, Math.min(100, Math.round(Number(notasMap[clave] ?? 0))));
                  return (
                    <View key={clave} style={styles.embFila}>
                      <Text style={[styles.embNum, { color: color.ink }]}>{n}</Text>
                      <View style={styles.embPista}>
                        <View style={[styles.embBarra, { width: `${n}%`, backgroundColor: color.surface2 }]} />
                        <Text style={[styles.embTexto, { color: color.ink2 }]}>{t(claveTexto)}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
              {nota?.dia ? (
                <Pie>{t("ficha_foto", { date: diaMes(nota.dia), round: nota.jornada, total: nota.jornada_total })}</Pie>
              ) : null}
            </>
          ) : (
            <Pie>{t("strategies_company_notes_none")}</Pie>
          )}
        </View>
      )}

      {!omega && ficha && !ficha.casa && enEvidencia && (
        <View style={styles.seccion}>
          {reglas.length > 0 && (
            <>
              <Text accessibilityRole="header" style={[styles.h3, { color: color.ink }]}>
                {ficha.es_dueno ? t("app_ficha_emp_tus_reglas") : t("app_ficha_reglas_h")}
              </Text>
              <View>
                {reglas.map((r, i) => (
                  <View key={r.clave} style={[styles.filaRegla, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
                    <Text style={[styles.reglaTitulo, { color: color.ink }]}>{r.titulo}</Text>
                    <Text style={[styles.reglaEstado, { color: r.cumple === true ? color.good : r.cumple === false ? color.bad : color.muted }]}>
                      {t(r.cumple === true ? "ficha_cumple" : r.cumple === false ? "ficha_no_cumple" : "ficha_sin_dato")}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          )}
          <Pie>
            {t(enEvidencia.origen === "mantenida" ? "ficha_mantenida" : "ficha_elegida")}
            {reglas.length > 0 ? ` ${t("ficha_cumple_n", { ok: cumplen, total: reglas.length })}` : ""}
          </Pie>
        </View>
      )}

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/paginas/como-funciona")}
        style={styles.botonEnlace}
      >
        <Text style={[styles.enlace, { color: color.accent }]}>{t("app_ficha_emp_como_notas")}</Text>
      </Pressable>
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  bloqueCifra: { gap: 10 },
  cifra: { flexDirection: "row", alignItems: "flex-end", flexWrap: "wrap", gap: 12 },
  cifraNum: { fontSize: 44, lineHeight: 46, fontWeight: "700", letterSpacing: -1.4, fontVariant: ["tabular-nums"] },
  cifraMeta: { paddingBottom: 4, gap: 1 },
  cifraSub: { fontSize: 15, lineHeight: 19 },
  cifraDif: { fontSize: 15, lineHeight: 19, fontWeight: "600", fontVariant: ["tabular-nums"] },
  fraseImpacto: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  tabla: { gap: 4 },
  filaMet: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12, paddingVertical: 11 },
  metEtiq: { fontSize: 15, lineHeight: 20 },
  metVal: { fontSize: 15, lineHeight: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
  seccion: { gap: 8, marginTop: 4 },
  h3: { fontSize: 18, lineHeight: 23, fontWeight: "700", letterSpacing: -0.2 },
  emb: { gap: 9 },
  embFila: { flexDirection: "row", alignItems: "center", gap: 12 },
  embNum: { width: 42, textAlign: "right", fontSize: 17, lineHeight: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
  embPista: { flex: 1, position: "relative", justifyContent: "center", minHeight: 34, borderRadius: 7, overflow: "hidden" },
  embBarra: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 7 },
  embTexto: { paddingVertical: 7, paddingHorizontal: 10, fontSize: 15, lineHeight: 20 },
  filaRegla: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, minHeight: 44, paddingVertical: 10 },
  reglaTitulo: { flex: 1, fontSize: 16, lineHeight: 21 },
  reglaEstado: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  botonEnlace: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  enlace: { fontSize: 15, fontWeight: "600" },
});
