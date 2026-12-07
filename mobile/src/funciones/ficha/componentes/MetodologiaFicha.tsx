import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import Svg, { Path, Rect } from "react-native-svg";
import { signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Pie } from "@/compartido/ui/Pie";
import type { CasaMetodologia, CatalogoFicha, FichaApi, ReglaCatalogoFicha } from "../modelo/tipos";

const ETIQUETA_PESO: Record<string, string> = {
  negocio: "strategies_weight_business",
  precio: "strategies_weight_price",
  deuda: "strategies_weight_debt",
  pronto: "strategies_weight_catalyst",
};

const MAXIMOS = new Set(["barata", "pb", "ev_ebitda", "deuda", "deuda_pn", "payout", "beta", "cortos"]);
const PORCENTAJES = new Set([
  "fcf", "rentables", "roa", "margen", "margen_neto", "crecen", "deuda_pn",
  "dividendo", "payout", "castigadas_pct", "fuerza_sp", "directivos", "cortos",
]);

function cifra(valor: number, locale: "es" | "en"): string {
  const decimales = Number.isInteger(valor) ? 0 : Number.isInteger(valor * 10) ? 1 : 2;
  return signo(valor, decimales, locale).replace(/^\+/, "");
}

function valorReglaTexto(
  def: ReglaCatalogoFicha,
  params: Record<string, unknown>,
  sectores: Record<string, string>,
  t: (clave: string, valores?: Record<string, string | number>) => string,
  locale: "es" | "en",
): string {
  const leer = (nombre: string) => params[nombre] ?? def.parametros.find((p) => p.nombre === nombre)?.defecto;
  if (def.clave === "tamano") {
    const p = def.parametros.find((x) => x.nombre === "hasta");
    const desde = Number(leer("desde"));
    const hasta = Number(leer("hasta"));
    const tope = p?.valores?.at(-1) ?? p?.maximo ?? Infinity;
    const suelo = def.parametros.find((x) => x.nombre === "desde")?.valores?.[0] ?? 0;
    if (hasta >= tope) return t("builder_regla_minimo", { valor: `${cifra(desde, locale)} M$` });
    if (desde <= suelo) return t("builder_regla_maximo", { valor: `${cifra(hasta, locale)} M$` });
    return t("builder_regla_rango", { desde: cifra(desde, locale), hasta: cifra(hasta, locale) });
  }
  const partes = def.parametros
    .map((p) => {
      const v = leer(p.nombre);
      if (Array.isArray(v)) return v.map((s) => sectores[String(s)] ?? String(s)).join(", ");
      if (typeof v !== "number") return v == null ? "" : String(v);
      return cifra(v, locale) + (PORCENTAJES.has(def.clave) ? " %" : "");
    })
    .filter(Boolean);
  if (partes.length !== 1 || def.parametros[0]?.tipo === "sectores") return partes.join(" · ");
  return t(MAXIMOS.has(def.clave) ? "builder_regla_maximo" : "builder_regla_minimo", { valor: partes[0] ?? "" });
}

type Props = {
  ficha: FichaApi;
  catalogo: CatalogoFicha | null;
  locale: "es" | "en";
  puedeCopiar: boolean;
  ocupado: boolean;
  onCopiar: () => void;
};

/** Pestaña Metodología de la ficha: salas de la casa, estado privado o receta completa con pesos y reglas. */
export function MetodologiaFicha({ ficha, catalogo, locale, puedeCopiar, ocupado, onCopiar }: Props) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const casa = (ficha.casa_metodologia ?? null) as CasaMetodologia | null;

  if (casa) {
    return (
      <View style={{ gap: 16 }}>
        <Seccion titulo={t("ficha_como_elige")}>
          <View style={[styles.cajaTexto, { backgroundColor: color.surface, borderRadius: medidas.radiusCard }]}>
            <Text style={{ color: color.ink, fontSize: 15, lineHeight: 22 }}>{casa.resumen}</Text>
          </View>
        </Seccion>
        {casa.pasos.length > 0 ? (
          <Seccion titulo={t("ficha_paso_a_paso")}>
            <Lista>
              {casa.pasos.map((p, i) => (
                <View key={p.titulo} style={styles.paso}>
                  <View style={[styles.numeroPaso, { backgroundColor: color.accentBg }]}>
                    <Text style={{ color: color.accent, fontSize: 13, fontWeight: "700" }}>{i + 1}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ color: color.ink, fontSize: 16, fontWeight: "600" }}>{p.titulo}</Text>
                    <Text style={{ color: color.muted, fontSize: 14, lineHeight: 20 }}>{p.texto}</Text>
                  </View>
                </View>
              ))}
            </Lista>
          </Seccion>
        ) : (
          <Pie>{t("ficha_pasos_privados")}</Pie>
        )}
      </View>
    );
  }

  const receta = ficha.receta;
  if (!receta) {
    return <BloquePrivado titulo={t("ficha_metodo_privado_t")} texto={t("ficha_metodo_privado")} />;
  }

  const pesosObj = (receta.pesos ?? {}) as Record<string, number>;
  const pesos = Object.entries(pesosObj).filter(([k, v]) => v > 0 && k !== "pregunta");
  const totalPesos = pesos.reduce((a, [, b]) => a + b, 0) || 1;
  const sinSector = Number(receta.max_por_sector) === 0;
  const cadaMes = ficha.cada_dia_1;
  const reglas = (receta.reglas ?? []) as { clave: string; params?: Record<string, unknown> }[];
  const excluidas = receta.excluidas ?? [];

  return (
    <View style={{ gap: 16 }}>
      <Seccion titulo={t("strategies_the_idea")}>
        <View style={[styles.cajaTexto, { backgroundColor: color.surface, borderRadius: medidas.radiusCard }]}>
          <Text style={{ color: color.ink, fontSize: 15, lineHeight: 22 }}>{receta.idea || t("strategies_no_idea")}</Text>
        </View>
      </Seccion>

      <Seccion titulo={t("ficha_reglas")}>
        <Lista>
          {reglas.length === 0 ? (
            <Fila titulo={t("strategies_no_extra_filters")} />
          ) : (
            reglas.map((r, i) => {
              const def = catalogo?.reglas.find((d) => d.clave === r.clave);
              const detalle = catalogo && def && def.parametros.length > 0
                ? valorReglaTexto(def, r.params ?? {}, catalogo.sectores, t, locale)
                : undefined;
              return <Fila key={`${r.clave}-${i}`} titulo={def?.titulo ?? r.clave} subtitulo={detalle || undefined} />;
            })
          )}
        </Lista>
      </Seccion>

      {pesos.length > 0 && (
        <Seccion titulo={t("ficha_que_pesa")}>
          <Lista>
            {pesos.map(([k, v]) => {
              const pct = Math.round((v * 100) / totalPesos);
              return (
                <View key={k} style={styles.peso}>
                  <View style={styles.pesoFila}>
                    <Text style={{ color: color.ink, fontSize: 16, flex: 1 }}>
                      {ETIQUETA_PESO[k] ? t(ETIQUETA_PESO[k]) : k}
                    </Text>
                    <Text style={{ color: color.muted, fontSize: 16, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
                      {pct}{"\u00A0"}%
                    </Text>
                  </View>
                  <View style={[styles.pista, { backgroundColor: color.surface2 }]}>
                    <View style={[styles.barra, { width: `${pct}%`, backgroundColor: color.accent }]} />
                  </View>
                </View>
              );
            })}
          </Lista>
        </Seccion>
      )}

      <Seccion titulo={t("strategies_portfolio")}>
        <Lista>
          <Fila
            titulo={t("ficha_empresas")}
            final={<Text style={{ color: color.muted, fontSize: 16 }}>{t("ficha_hasta", { count: receta.n_empresas })}</Text>}
          />
          <Fila
            titulo={t("ficha_reparto")}
            final={
              <Text style={{ color: color.muted, fontSize: 16 }}>
                {receta.reparto === "igual" ? t("strategies_equal_weights") : t("strategies_score_weights")}
              </Text>
            }
          />
          <Fila
            titulo={t("ficha_por_sector")}
            final={
              <Text style={{ color: color.muted, fontSize: 16 }}>
                {sinSector ? t("ficha_sin_limite") : t("ficha_max_sector", { count: receta.max_por_sector })}
              </Text>
            }
          />
          {cadaMes ? (
            <Fila
              titulo={t("ficha_cada_mes")}
              final={
                <Text style={{ color: color.muted, fontSize: 16 }}>
                  {cadaMes === "mantener" ? t("ficha_se_mantiene") : t("ficha_se_revisa")}
                </Text>
              }
            />
          ) : null}
          {excluidas.length > 0 ? (
            <Fila titulo={t("ficha_excluidas")} subtitulo={excluidas.join(", ")} />
          ) : null}
        </Lista>
        <Pie>{t("ficha_revision_pie")}</Pie>
      </Seccion>

      {puedeCopiar && (
        <Boton secundario texto={t("strategies_copy_adjust")} deshabilitado={ocupado} onPress={onCopiar} />
      )}
      {!ficha.casa && <Pie>{t("strategies_user_strategy_disclaimer")}</Pie>}
    </View>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  const { color } = useTema();
  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.cab, { color: color.muted }]}>{titulo}</Text>
      {children}
    </View>
  );
}

export function BloquePrivado({ titulo, texto }: { titulo: string; texto: string }) {
  const { color } = useTema();
  return (
    <View style={styles.privado}>
      <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke={color.muted} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
        <Rect x={5} y={10.5} width={14} height={10} rx={2} />
        <Path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />
      </Svg>
      <Text style={{ color: color.ink, fontSize: 17, fontWeight: "700", textAlign: "center" }}>{titulo}</Text>
      <Text style={{ color: color.muted, fontSize: 15, lineHeight: 21, textAlign: "center" }}>{texto}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  cab: { fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
  cajaTexto: { padding: 14 },
  paso: { flexDirection: "row", gap: 12, paddingVertical: 12, alignItems: "flex-start" },
  numeroPaso: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", marginTop: 1 },
  peso: { paddingVertical: 12, gap: 8 },
  pesoFila: { flexDirection: "row", alignItems: "center", gap: 12 },
  pista: { height: 4, borderRadius: 2, overflow: "hidden" },
  barra: { height: 4, borderRadius: 2 },
  privado: { alignItems: "center", gap: 8, paddingVertical: 28, paddingHorizontal: 16 },
});
