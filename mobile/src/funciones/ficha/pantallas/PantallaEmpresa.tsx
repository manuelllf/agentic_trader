import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Pie } from "@/compartido/ui/Pie";
import { Vacio } from "@/compartido/ui/Vacio";
import { useEmpresa, useFicha } from "../consultas/ficha";
import type { EvidenciaFormacion, MercadoFicha, PosicionFicha, RendimientoFicha } from "../modelo/tipos";

const NOTAS = [
  ["negocio", "strategies_weight_business"],
  ["precio", "strategies_weight_price"],
  ["deuda", "strategies_weight_debt"],
  ["pronto", "strategies_weight_catalyst"],
] as const;

/** Hoja de empresa (pantalla 18): semana, sitio en la cartera, notas de entrada y reglas cumplidas. */
export function PantallaEmpresa({ id, ticker }: { id: string; ticker: string }) {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const fichaQuery = useFicha(id);
  const ficha = fichaQuery.data ?? null;
  const omega = ficha?.casa === "omega";
  const empresa = useEmpresa(omega ? "" : id, omega ? "" : ticker);

  if (fichaQuery.isPending && !ficha) {
    return (
      <PaginaDetalle hoja titulo={ticker}>
        <Esqueleto alto={40} ancho="45%" />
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
  const posicion = (ficha?.posiciones as PosicionFicha[] | undefined)?.find((p) => p.ticker === ticker);
  const cotizacion = mercado?.empresas[ticker] ?? null;
  const semana = cotizacion?.rentabilidad ?? null;
  const sp = mercado?.sp500 ?? null;
  const diff = semana != null && sp != null ? semana - sp : null;
  const precio = cotizacion?.precio ?? (omega && posicion?.precio != null ? Number(posicion.precio) : null);
  const peso = enEvidencia ? Number(enEvidencia.peso) : posicion?.peso != null ? Number(posicion.peso) : null;
  const rend = enEvidencia?.rendimiento;
  const formacion = evidencia?.formacion;

  let entro = "-";
  if (omega) {
    entro = posicion?.entrada_dia
      ? t("ficha_entro_omega", {
          date: diaMes(posicion.entrada_dia),
          price: precioTxt(posicion.entrada_precio != null ? Number(posicion.entrada_precio) : null),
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
    : rend?.estado === "disponible" && rend.rentabilidad_pct != null
      ? `${porcentaje(rend.rentabilidad_pct, 1, locale)}${rend.sp500_pct != null ? ` · S&P ${porcentaje(rend.sp500_pct, 1, locale)}` : ""}`
      : "-";

  const reglas = enEvidencia?.reglas ?? [];
  const cumplen = reglas.filter((r) => r.cumple === true).length;
  const nota = empresa.data ?? null;
  const notasMap = (nota?.notas ?? null) as Record<string, unknown> | null;
  const colorDif = diff == null ? color.muted : claseSigno(diff) === "up" ? color.good : claseSigno(diff) === "dn" ? color.bad : color.muted;

  return (
    <PaginaDetalle hoja titulo={ticker}>
      {semana != null && (
        <View style={{ gap: 2 }}>
          <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18 }}>{t("ficha_empresa_semana")}</Text>
          <Text style={[styles.cifra, { color: color.ink }]}>{porcentaje(semana, 1, locale)}</Text>
          {diff != null && (
            <Text style={{ color: color.muted, fontSize: 15, lineHeight: 20 }}>
              {t.rich("ficha_frente_sp_corto", {
                diff: `${signo(diff, 1, locale)}\u00A0pp`,
                dif: (chunks) => <Text style={{ color: colorDif, fontWeight: "600" }}>{chunks}</Text>,
              })}
            </Text>
          )}
        </View>
      )}

      {ficha && (
        <View style={{ gap: 6 }}>
          <Text style={[styles.cab, { color: color.muted }]}>{t("ficha_en_cartera")}</Text>
          <Lista>
            <Fila titulo={t("ficha_precio")} final={<Text style={[styles.valor, { color: color.muted }]}>{precioTxt(precio)}</Text>} />
            <Fila titulo={t("ficha_peso")} final={<Text style={[styles.valor, { color: color.muted }]}>{peso == null ? "-" : `${uno.format(peso)}\u00A0%`}</Text>} />
            <Fila titulo={t(omega ? "ficha_desde_entrada" : "ficha_desde_formacion")} final={<Text style={[styles.valor, { color: color.muted }]}>{desde}</Text>} />
            <Fila titulo={t("ficha_entro")} final={<Text style={[styles.valor, { color: color.muted }]}>{entro}</Text>} />
          </Lista>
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
        <View style={{ gap: 6 }}>
          <Text style={[styles.cab, { color: color.muted }]}>{t("ficha_notas")}</Text>
          {empresa.isPending ? (
            <Esqueleto alto={120} ancho="100%" />
          ) : notasMap ? (
            <>
              <Lista>
                {NOTAS.map(([clave, claveTexto]) => {
                  const n = Math.max(0, Math.min(100, Math.round(Number(notasMap[clave] ?? 0))));
                  return <Nota key={clave} etiqueta={t(claveTexto)} valor={n} />;
                })}
                <Fila
                  titulo={t("ficha_como_notas")}
                  final={<Chevron />}
                  alPulsar={() => router.push("/paginas/como-funciona")}
                />
              </Lista>
              {nota?.dia ? (
                <Pie>{t("ficha_foto", { date: diaMes(nota.dia), round: nota.jornada, total: nota.jornada_total })}</Pie>
              ) : null}
            </>
          ) : (
            <>
              <Lista>
                <Fila
                  titulo={t("ficha_como_notas")}
                  final={<Chevron />}
                  alPulsar={() => router.push("/paginas/como-funciona")}
                />
              </Lista>
              <Pie>{t("strategies_company_notes_none")}</Pie>
            </>
          )}
        </View>
      )}

      {!omega && ficha && !ficha.casa && enEvidencia && (
        <View style={{ gap: 6 }}>
          {reglas.length > 0 && (
            <>
              <Text style={[styles.cab, { color: color.muted }]}>{t("ficha_reglas")}</Text>
              <Lista>
                {reglas.map((r) => (
                  <Fila
                    key={r.clave}
                    titulo={r.titulo}
                    final={
                      <Text style={[styles.valor, { color: r.cumple === true ? color.good : r.cumple === false ? color.bad : color.muted }]}>
                        {t(r.cumple === true ? "ficha_cumple" : r.cumple === false ? "ficha_no_cumple" : "ficha_sin_dato")}
                      </Text>
                    }
                  />
                ))}
              </Lista>
            </>
          )}
          <Pie>
            {t(enEvidencia.origen === "mantenida" ? "ficha_mantenida" : "ficha_elegida")}
            {reglas.length > 0 ? ` ${t("ficha_cumple_n", { ok: cumplen, total: reglas.length })}` : ""}
          </Pie>
        </View>
      )}
    </PaginaDetalle>
  );
}

function Nota({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  const { color } = useTema();
  return (
    <View style={styles.nota}>
      <View style={styles.fila}>
        <Text numberOfLines={1} style={[styles.etiqueta, { color: color.ink }]}>{etiqueta}</Text>
        <Text style={[styles.valor, { color: color.muted }]}>{valor}/100</Text>
      </View>
      <View style={[styles.pista, { backgroundColor: color.surface2 }]}>
        <View style={[styles.barra, { width: `${valor}%`, backgroundColor: color.accent }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cifra: { fontSize: 34, lineHeight: 41, fontWeight: "700", letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
  cab: { fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
  nota: { paddingVertical: 12, gap: 8 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12 },
  etiqueta: { flex: 1, fontSize: 16, lineHeight: 22 },
  valor: { fontSize: 15, lineHeight: 20, fontWeight: "600", fontVariant: ["tabular-nums"] },
  pista: { height: 4, borderRadius: 2, overflow: "hidden" },
  barra: { height: 4, borderRadius: 2 },
});
