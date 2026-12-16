import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Chevron } from "@/compartido/ui/Fila";
import { Pie } from "@/compartido/ui/Pie";
import { Pildora, type Tono } from "@/compartido/ui/Pildora";
import type { CasaMetodologia, EvidenciaFormacion, FichaApi, MercadoFicha, PosicionFicha, RendimientoFicha } from "../modelo/tipos";
import { FrenteMercado } from "@/compartido/estrategia/FrenteMercado";
import { usePreviewReceta } from "@/compartido/estrategia/previewReceta";
import { useCatalogoFicha } from "../consultas/ficha";
import { HojaMetodoHistorico } from "./HojaMetodoHistorico";
import { BloquePrivado } from "./MetodologiaFicha";

const MOTIVOS: Record<string, string> = {
  excluida_manual: "strategies_evidence_manual_exclusion",
  metodologia_cambiada: "strategies_evidence_method_changed",
  regla_no_cumplida: "strategies_evidence_rule_failed",
  sigue_elegible_sin_entrar: "strategies_evidence_still_eligible",
  no_disponible: "strategies_evidence_unavailable",
};

type Dato = "sem" | "peso" | "vs" | "entrada";
const ETIQUETA_DATO: Record<Dato, string> = {
  sem: "app_ficha_dato_semana",
  peso: "app_ficha_dato_peso",
  vs: "app_ficha_dato_vs",
  entrada: "app_ficha_dato_compra",
};
const TONO: Record<"up" | "dn" | "fl", Tono> = { up: "bien", dn: "mal", fl: "neutro" };

type FilaCartera = {
  ticker: string;
  nombre: string;
  peso: number;
  semana: number | null;
  precio: number | null;
  compraMedia: number | null;
  vs: number | null;
  entrada: number | null;
};

/** Pestaña Cartera de la ficha (maqueta R15-R16, R21-R23). */
export function CarteraFicha({ ficha, locale, cierreVentana }: {
  ficha: FichaApi;
  locale: "es" | "en";
  cierreVentana?: string | null;
}) {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const [indice, setIndice] = useState(0);
  const [metodoAbierto, setMetodoAbierto] = useState(false);

  const mercado = (ficha.mercado ?? null) as MercadoFicha | null;
  const rendimiento = (ficha.rendimiento ?? null) as RendimientoFicha | null;
  const casaMetodo = (ficha.casa_metodologia ?? null) as CasaMetodologia | null;
  const omega = ficha.casa === "omega";
  const evidencia: EvidenciaFormacion | null = omega ? null : (rendimiento?.evidencia ?? null);
  const sp = mercado?.sp500 ?? null;
  const etiquetaLocale = locale === "en" ? "en-US" : "es-ES";
  const uno = new Intl.NumberFormat(etiquetaLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dos = new Intl.NumberFormat(etiquetaLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const diaMes = (valor: string) => {
    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) return valor;
    return new Intl.DateTimeFormat(etiquetaLocale, { day: "numeric", month: "short", timeZone: "UTC" })
      .format(fecha)
      .replace(".", "");
  };

  const posiciones = ficha.posiciones as PosicionFicha[];
  const porTicker = new Map(posiciones.map((p) => [p.ticker, p]));
  const nombresReceta = ficha.receta?.nombres ?? {};
  const nombreCorto = (ticker: string) => porTicker.get(ticker)?.nombre || nombresReceta[ticker] || ticker;

  const compras = (ficha.rendimiento as RendimientoFicha | null)?.compras ?? {};
  // Sin cartera formada se enseña la que entraría hoy, como en Mías (misma caché).
  const sinFormar = posiciones.length === 0 && !ficha.casa && Boolean(ficha.receta);
  const preview = usePreviewReceta(ficha.id, ficha.receta, sinFormar);
  const catalogo = useCatalogoFicha(sinFormar);

  const filas: FilaCartera[] = evidencia
    ? evidencia.posiciones.map((p) => {
        const pos = porTicker.get(p.ticker);
        const compra = compras[p.ticker] ?? (pos?.entrada_precio != null ? Number(pos.entrada_precio) : null);
        return {
          ticker: p.ticker,
          nombre: nombreCorto(p.ticker),
          peso: Number(p.peso),
          semana: mercado?.empresas[p.ticker]?.rentabilidad ?? null,
          precio: mercado?.empresas[p.ticker]?.precio ?? null,
          compraMedia: compra,
          vs: p.rendimiento.estado === "disponible" ? p.rendimiento.diferencia_pp : null,
          entrada: null,
        };
      })
    : posiciones.map((p) => ({
        ticker: p.ticker,
        nombre: p.nombre || nombresReceta[p.ticker] || p.ticker,
        peso: Number(p.peso ?? 0),
        semana: mercado?.empresas[p.ticker]?.rentabilidad ?? null,
        precio: mercado?.empresas[p.ticker]?.precio ?? (omega && p.precio != null ? Number(p.precio) : null),
        compraMedia: compras[p.ticker] ?? (p.entrada_precio != null ? Number(p.entrada_precio) : null),
        vs: null,
        entrada: omega && p.retorno != null ? Number(p.retorno) : null,
      }));

  const previa = preview.data;
  if (filas.length === 0 && previa && previa.elegidas.length > 0) {
    return (
      <View style={styles.raiz}>
        <View>
          {previa.elegidas.map((e, i) => (
            <View key={e.ticker} style={[styles.fila, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
              <View style={styles.ladoIzq}>
                <Text numberOfLines={1} style={[styles.nombreEmp, { color: color.ink }]}>
                  {e.corto?.trim() || e.nombre?.trim() || e.ticker}
                </Text>
                <Text numberOfLines={1} style={[styles.subEmp, { color: color.muted }]}>{t("app_ficha_entraria_sub")}</Text>
              </View>
              <Pildora texto={`${uno.format(e.peso)} %`} tono="neutro" solida />
            </View>
          ))}
        </View>
        <FrenteMercado perfil={previa.perfil} sectores={catalogo.data?.sectores ?? {}} />
        <Pie>{t("strategies_user_strategy_disclaimer")}</Pie>
      </View>
    );
  }

  if (filas.length === 0) {
    if (rendimiento?.estado === "privado" && !ficha.casa) {
      return <BloquePrivado titulo={t("app_ficha_privada_cartera_t")} texto={t("app_ficha_privada_d")} />;
    }
    return (
      <Pie>
        {ficha.casa && !casaMetodo?.pasos.length
          ? t("strategies_house_portfolio_delay_note")
          : t("strategies_no_visible_portfolio")}
      </Pie>
    );
  }

  const datos: Dato[] = [];
  if (filas.some((x) => x.semana != null)) datos.push("sem");
  datos.push("peso");
  if (omega ? filas.some((x) => x.entrada != null) : filas.some((x) => x.vs != null)) datos.push(omega ? "entrada" : "vs");
  const dato = datos[indice % datos.length] ?? "peso";
  const ciclar = () => setIndice((n) => n + 1);

  const valorDe = (x: FilaCartera): { texto: string; tono: Tono } => {
    if (dato === "peso") return { texto: Number.isFinite(x.peso) ? `${uno.format(x.peso)}\u00A0%` : "-", tono: "neutro" };
    if (dato === "vs") return x.vs == null ? { texto: "-", tono: "neutro" } : { texto: signo(x.vs, 1, locale), tono: TONO[claseSigno(x.vs)] };
    if (dato === "entrada") return x.entrada == null ? { texto: "-", tono: "neutro" } : { texto: porcentaje(x.entrada, 1, locale), tono: TONO[claseSigno(x.entrada)] };
    if (x.semana == null) return { texto: "-", tono: "neutro" };
    return { texto: porcentaje(x.semana, 1, locale), tono: sp == null ? "neutro" : TONO[claseSigno(x.semana - sp)] };
  };

  const encima = sp == null ? 0 : filas.filter((x) => x.semana != null && x.semana > sp).length;
  const cabecera = omega || !mercado
    ? t("app_ficha_cartera_cab_simple", { count: filas.length })
    : t("app_ficha_cartera_cab", { count: filas.length, above: encima });

  const f = evidencia?.formacion;
  const cambios = evidencia?.cambios ?? null;
  const nuevas = cambios?.entradas ?? [];
  const razon = (s: NonNullable<typeof cambios>["salidas"][number]) => {
    const regla = s.causa === "regla_no_cumplida" ? s.reglas.find((r) => r.cumple === false) : undefined;
    return regla ? t("ficha_motivo_regla", { rule: regla.titulo }) : t(MOTIVOS[s.causa] ?? "strategies_evidence_unavailable");
  };
  const hora = mercado?.consultado
    ? new Intl.DateTimeFormat(etiquetaLocale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(mercado.consultado))
    : null;
  const cierraTexto = cierreVentana
    ? new Date(cierreVentana).toLocaleString(etiquetaLocale, { weekday: "long", hour: "2-digit", minute: "2-digit" })
    : null;

  const subtituloDe = (x: FilaCartera, esNueva: boolean) => {
    if (esNueva) return t("app_ficha_nueva_sub", { ticker: x.ticker });
    if (x.compraMedia != null) return t("app_ficha_compra_media", { ticker: x.ticker, precio: `${dos.format(x.compraMedia)}\u00A0$` });
    if (x.precio != null) return t("app_ficha_precio_sub", { ticker: x.ticker, precio: `${dos.format(x.precio)}\u00A0$` });
    return t("app_ficha_peso_sub", { ticker: x.ticker, peso: `${uno.format(x.peso)}\u00A0%` });
  };

  const invertido = filas.reduce((a, x) => a + (Number.isFinite(x.peso) ? x.peso : 0), 0);
  const caja = Math.max(0, 100 - invertido);
  const hayCaja = !omega && caja > 0.1;
  const textoCaja = dato === "peso"
    ? `${uno.format(caja)}\u00A0%`
    : dato === "sem"
      ? porcentaje(0, 1, locale)
      : "-";

  return (
    <View style={styles.raiz}>
      <View>
        <View style={styles.cabLista}>
          <Text style={[styles.mini, { color: color.muted }]}>{cabecera}</Text>
          {datos.length > 1 && (
            <Pressable accessibilityRole="button" onPress={ciclar} hitSlop={8} style={styles.botonCiclo}>
              <Text style={[styles.enlace, { color: color.accent }]}>{t(ETIQUETA_DATO[dato])}</Text>
            </Pressable>
          )}
        </View>
        {filas.map((x, i) => {
          const { texto, tono } = valorDe(x);
          const esNueva = nuevas.includes(x.ticker);
          return (
            <View key={x.ticker} style={[styles.fila, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={x.nombre}
                onPress={() => router.push({ pathname: "/ficha/empresa", params: { id: ficha.id, ticker: x.ticker } })}
                style={({ pressed }) => [styles.ladoIzq, pressed && { opacity: 0.7 }]}
              >
                <Text numberOfLines={1} style={[styles.nombreEmp, { color: color.ink }]}>{x.nombre}</Text>
                <Text numberOfLines={1} style={[styles.subEmp, { color: esNueva ? color.accent : color.muted }]}>
                  {subtituloDe(x, esNueva)}
                </Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t(ETIQUETA_DATO[dato])} onPress={ciclar} hitSlop={6}>
                <Pildora texto={texto} tono={tono} solida />
              </Pressable>
            </View>
          );
        })}

        {hayCaja && (
          <View style={[styles.fila, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
            <View style={styles.ladoIzq}>
              <Text numberOfLines={1} style={[styles.nombreEmp, { color: color.ink }]}>{t("app_ficha_caja")}</Text>
              <Text numberOfLines={1} style={[styles.subEmp, { color: color.muted }]}>{t("app_ficha_caja_sub")}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={t(ETIQUETA_DATO[dato])} onPress={ciclar} hitSlop={6}>
              <Pildora texto={textoCaja} tono="neutro" solida />
            </Pressable>
          </View>
        )}

        {ficha.es_dueno && cierraTexto && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/ventana/${ficha.id}`)}
            style={({ pressed }) => [
              styles.fila,
              { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
              pressed && { opacity: 0.7 },
            ]}
          >
            <View style={styles.ladoIzq}>
              <Text style={[styles.nombreEmp, { color: color.ink }]}>{t("app_ficha_cambiar_cartera")}</Text>
              <Text style={[styles.subEmp, { color: color.muted }]}>{t("app_ficha_hasta_cierra", { cierra: cierraTexto })}</Text>
            </View>
            <Chevron />
          </Pressable>
        )}
      </View>

      {f && !f.receta_vigente && <Pie>{t("strategies_evidence_method_changed_note")}</Pie>}
      {f?.estado_foto === "sin_datos" && <Pie>{t("strategies_evidence_photo_missing")}</Pie>}
      {f?.estado_reglas === "version_no_soportada" && <Pie>{t("strategies_evidence_rule_version_unsupported")}</Pie>}

      {f && !f.receta_vigente && (
        <>
          <Pressable
            accessibilityRole="button"
            onPress={() => setMetodoAbierto(true)}
            style={({ pressed }) => [styles.fila, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.nombreEmp, { color: color.accent, flex: 1 }]}>{t("ficha_metodo_historico")}</Text>
            <Chevron />
          </Pressable>
          <HojaMetodoHistorico formacion={f} visible={metodoAbierto} onCerrar={() => setMetodoAbierto(false)} />
        </>
      )}

      {cambios && f && (cambios.entradas.length > 0 || cambios.salidas.length > 0) && (
        <View style={styles.bloqueCambios}>
          <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
            {t("ficha_cambios_del", { date: diaMes(f.desde) })}
          </Text>
          {cambios.entradas.map((tk, i) => (
            <View key={`e-${tk}`} style={[styles.fila, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
              <View style={styles.ladoIzq}>
                <Text style={[styles.nombreEmp, { color: color.ink }]}>{nombreCorto(tk)}</Text>
                <Text style={[styles.subEmp, { color: color.good }]}>{t("ficha_entra")}</Text>
              </View>
            </View>
          ))}
          {cambios.salidas.map((s, i) => (
            <View
              key={`s-${s.ticker}`}
              style={[
                styles.fila,
                (i > 0 || cambios.entradas.length > 0) && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
              ]}
            >
              <View style={styles.ladoIzq}>
                <Text style={[styles.nombreEmp, { color: color.ink }]}>{nombreCorto(s.ticker)}</Text>
                <Text style={[styles.subEmp, { color: color.muted }]}>{t("app_ficha_sale_por", { reason: razon(s) })}</Text>
              </View>
            </View>
          ))}
        </View>
      )}

      {(mercado || !ficha.casa) && (
        <Pie>
          {[
            mercado ? (hora ? t("app_ficha_precios_hora", { time: hora, date: diaMes(mercado.dia) }) : t("app_ficha_precios_dia", { date: diaMes(mercado.dia) })) : null,
            !ficha.casa ? t("strategies_user_strategy_disclaimer") : null,
          ]
            .filter(Boolean)
            .join("\n")}
        </Pie>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { gap: 16 },
  cabLista: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 4, minHeight: 32 },
  mini: { fontSize: 13, lineHeight: 18 },
  botonCiclo: { minHeight: 36, justifyContent: "center", paddingLeft: 8 },
  enlace: { fontSize: 15, fontWeight: "600" },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  ladoIzq: { flex: 1, minWidth: 0, gap: 1 },
  nombreEmp: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  subEmp: { fontSize: 15, lineHeight: 20 },
  bloqueCambios: { marginTop: 8 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2, marginBottom: 6 },
});
