import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Hoja } from "@/compartido/ui/Hoja";
import { Lista } from "@/compartido/ui/Lista";
import { Pie } from "@/compartido/ui/Pie";
import { Pildora, type Tono } from "@/compartido/ui/Pildora";
import type { CasaMetodologia, EvidenciaFormacion, FichaApi, MercadoFicha, PosicionFicha, RendimientoFicha } from "../modelo/tipos";
import { BloquePrivado } from "./MetodologiaFicha";

const MOTIVOS: Record<string, string> = {
  excluida_manual: "strategies_evidence_manual_exclusion",
  metodologia_cambiada: "strategies_evidence_method_changed",
  regla_no_cumplida: "strategies_evidence_rule_failed",
  sigue_elegible_sin_entrar: "strategies_evidence_still_eligible",
  no_disponible: "strategies_evidence_unavailable",
};

const ETIQUETA_PESO: Record<string, string> = {
  negocio: "strategies_weight_business",
  precio: "strategies_weight_price",
  deuda: "strategies_weight_debt",
  pronto: "strategies_weight_catalyst",
  pregunta: "strategies_weight_question",
};

type Dato = "sem" | "peso" | "vs" | "entrada";
const ETIQUETA_DATO: Record<Dato, string> = {
  sem: "ficha_dato_semana",
  peso: "ficha_dato_peso",
  vs: "ficha_dato_vs",
  entrada: "ficha_dato_entrada",
};
const TONO: Record<"up" | "dn" | "fl", Tono> = { up: "bien", dn: "mal", fl: "neutro" };

type FilaCartera = {
  ticker: string;
  peso: number;
  semana: number | null;
  precio: number | null;
  vs: number | null;
  entrada: number | null;
};

/** Pestaña Cartera de la ficha: posiciones con píldora ciclable, cambios de formación y método histórico. */
export function CarteraFicha({ ficha, locale }: { ficha: FichaApi; locale: "es" | "en" }) {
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

  const filas: FilaCartera[] = evidencia
    ? evidencia.posiciones.map((p) => ({
        ticker: p.ticker,
        peso: Number(p.peso),
        semana: mercado?.empresas[p.ticker]?.rentabilidad ?? null,
        precio: mercado?.empresas[p.ticker]?.precio ?? null,
        vs: p.rendimiento.estado === "disponible" ? p.rendimiento.diferencia_pp : null,
        entrada: null,
      }))
    : (ficha.posiciones as PosicionFicha[]).map((p) => ({
        ticker: p.ticker,
        peso: Number(p.peso ?? 0),
        semana: mercado?.empresas[p.ticker]?.rentabilidad ?? null,
        precio: mercado?.empresas[p.ticker]?.precio ?? (omega && p.precio != null ? Number(p.precio) : null),
        vs: null,
        entrada: omega && p.retorno != null ? Number(p.retorno) : null,
      }));

  if (filas.length === 0) {
    if (rendimiento?.estado === "privado" && !ficha.casa) {
      return <BloquePrivado titulo={t("ficha_cartera_privada_t")} texto={t("ficha_cartera_privada")} />;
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
    if (dato === "entrada") return x.entrada == null ? { texto: "-", tono: "neutro" } : { texto: porcentaje(x.entrada, 1, locale), tono: "neutro" };
    if (x.semana == null) return { texto: "-", tono: "neutro" };
    return { texto: porcentaje(x.semana, 1, locale), tono: sp == null ? "neutro" : TONO[claseSigno(x.semana - sp)] };
  };

  const encima = sp == null ? 0 : filas.filter((x) => x.semana != null && claseSigno(x.semana - sp) === "up").length;
  const cabecera = omega
    ? t("ficha_cartera_cab_omega", { count: filas.length })
    : mercado
      ? t("ficha_cartera_cab", { count: filas.length, above: encima })
      : t("strategies_portfolio_count", { count: filas.length });

  const f = evidencia?.formacion;
  const cambios = evidencia?.cambios ?? null;
  const nuevas = cambios?.entradas ?? [];
  const razon = (s: NonNullable<typeof cambios>["salidas"][number]) => {
    const regla = s.causa === "regla_no_cumplida" ? s.reglas.find((r) => r.cumple === false) : undefined;
    return regla ? t("ficha_motivo_regla", { rule: regla.titulo }) : t(MOTIVOS[s.causa] ?? "strategies_evidence_unavailable");
  };
  const pesos = f?.pesos ? Object.entries(f.pesos).filter(([, v]) => v > 0) : [];
  const totalPesos = pesos.reduce((s, [, v]) => s + v, 0) || 1;
  const hora = mercado?.consultado
    ? new Intl.DateTimeFormat(etiquetaLocale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(mercado.consultado))
    : null;

  return (
    <View style={{ gap: 16 }}>
      <View>
        <View style={styles.cabLista}>
          <Text style={{ color: color.muted, fontSize: 13 }}>{cabecera}</Text>
          <Pressable accessibilityRole="button" onPress={ciclar} hitSlop={8}>
            <Text style={{ color: color.accent, fontSize: 13, fontWeight: "600" }}>{t(ETIQUETA_DATO[dato])}</Text>
          </Pressable>
        </View>
        {filas.map((x, i) => {
          const { texto, tono } = valorDe(x);
          const pesoTxt = `${uno.format(x.peso)}\u00A0%`;
          const esNueva = nuevas.includes(x.ticker);
          return (
            <Pressable
              key={x.ticker}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: "/ficha/empresa", params: { id: ficha.id, ticker: x.ticker } })}
              style={({ pressed }) => [styles.posicion, pressed && { backgroundColor: color.surface2 }]}
            >
              {i > 0 && <View style={[styles.separador, { backgroundColor: color.line }]} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: color.ink, fontSize: 17, lineHeight: 22, fontWeight: "600" }}>{x.ticker}</Text>
                <Text numberOfLines={1} style={{ color: esNueva ? color.accent : color.muted, fontSize: 14, lineHeight: 19 }}>
                  {esNueva ? t("ficha_nueva") : x.precio == null ? pesoTxt : `${pesoTxt} · ${dos.format(Number(x.precio))}\u00A0$`}
                </Text>
              </View>
              <Pressable accessibilityRole="button" onPress={ciclar} hitSlop={6}>
                <Pildora texto={texto} tono={tono} solida />
              </Pressable>
              <Chevron />
            </Pressable>
          );
        })}
      </View>

      {f && !f.receta_vigente && <Pie>{t("strategies_evidence_method_changed_note")}</Pie>}
      {f?.estado_foto === "sin_datos" && <Pie>{t("strategies_evidence_photo_missing")}</Pie>}
      {f?.estado_reglas === "version_no_soportada" && <Pie>{t("strategies_evidence_rule_version_unsupported")}</Pie>}

      {f && !f.receta_vigente && (
        <>
          <Lista>
            <Fila titulo={t("ficha_metodo_historico")} final={<Chevron />} alPulsar={() => setMetodoAbierto(true)} />
          </Lista>
          <Hoja visible={metodoAbierto} titulo={t("ficha_metodo_historico")} onCerrar={() => setMetodoAbierto(false)}>
            {f.idea ? (
              <View style={{ gap: 6 }}>
                <Text style={[styles.cabSeccion, { color: color.muted }]}>{t("strategies_idea")}</Text>
                <Text style={{ color: color.ink, fontSize: 15, lineHeight: 21 }}>{f.idea}</Text>
              </View>
            ) : null}
            {f.reglas.length > 0 && (
              <View style={{ gap: 6 }}>
                <Text style={[styles.cabSeccion, { color: color.muted }]}>{t("ficha_reglas")}</Text>
                <Lista>
                  {f.reglas.map((r) => (
                    <Fila key={r.clave} titulo={r.titulo} subtitulo={r.detalle} />
                  ))}
                </Lista>
              </View>
            )}
            {pesos.length > 0 && (
              <View style={{ gap: 6 }}>
                <Text style={[styles.cabSeccion, { color: color.muted }]}>{t("strategies_priorities")}</Text>
                <Lista>
                  {pesos.map(([k, v]) => (
                    <Fila
                      key={k}
                      titulo={ETIQUETA_PESO[k] ? t(ETIQUETA_PESO[k]) : k}
                      final={<Text style={{ color: color.muted, fontSize: 16 }}>{Math.round((v * 100) / totalPesos)}{"\u00A0"}%</Text>}
                    />
                  ))}
                </Lista>
              </View>
            )}
            <View style={{ gap: 6 }}>
              <Text style={[styles.cabSeccion, { color: color.muted }]}>{t("ficha_reparto")}</Text>
              <Text style={{ color: color.ink2, fontSize: 15, lineHeight: 21 }}>
                {f.n_empresas !== null
                  ? t("strategies_allocation_summary", {
                      count: f.n_empresas,
                      allocation: f.reparto === "igual" ? t("strategies_equal_weights") : t("strategies_score_weights"),
                      sectorLimit: f.max_por_sector
                        ? t("strategies_sector_limit", { count: f.max_por_sector })
                        : t("strategies_no_sector_limit"),
                    })
                  : t("strategies_evidence_recipe_unavailable")}
              </Text>
            </View>
          </Hoja>
        </>
      )}

      {cambios && f && (cambios.entradas.length > 0 || cambios.salidas.length > 0) && (
        <View style={{ gap: 6 }}>
          <Text style={[styles.cabSeccion, { color: color.muted }]}>{t("ficha_cambios_del", { date: diaMes(f.desde) })}</Text>
          <Lista>
            {cambios.entradas.map((tk) => (
              <Fila key={`e-${tk}`} titulo={tk} subtitulo={t("ficha_entra")} />
            ))}
            {cambios.salidas.map((s) => (
              <Fila key={`s-${s.ticker}`} titulo={s.ticker} subtitulo={t("ficha_sale", { reason: razon(s) })} />
            ))}
          </Lista>
        </View>
      )}

      {(mercado || !ficha.casa) && (
        <Pie>
          {[
            mercado ? t("ficha_precios_de", { time: hora ?? "-", date: diaMes(mercado.dia) }) : null,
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
  cabLista: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 6 },
  cabSeccion: { fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
  posicion: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 62, paddingVertical: 8, paddingHorizontal: 16, marginHorizontal: -16 },
  separador: { position: "absolute", top: 0, left: 16, right: 0, height: 1 },
});
