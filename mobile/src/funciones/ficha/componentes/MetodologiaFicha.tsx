import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { signo } from "@vennett/liga-dominio";
import { TextoEstrategia } from "@/compartido/estrategia/TextoEstrategia";
import { enLista } from "@/compartido/estrategia/frase";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Pie } from "@/compartido/ui/Pie";
import type { CasaMetodologia, CatalogoFicha, FichaApi, ReglaCatalogoFicha } from "../modelo/tipos";

const ETIQUETA_PESO: Record<string, string> = {
  negocio: "app_ficha_nota_negocio",
  precio: "app_ficha_nota_precio",
  deuda: "app_ficha_nota_deuda",
  pronto: "app_ficha_nota_pronto",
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
  nombres: Record<string, string>,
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
    const enMillones = (x: number) => (locale === "en" ? `$${cifra(x, locale)}M` : `${cifra(x, locale)} M$`);
    if (hasta >= tope) return t("builder_regla_minimo", { valor: enMillones(desde) });
    if (desde <= suelo) return t("builder_regla_maximo", { valor: enMillones(hasta) });
    return t("builder_regla_rango", { desde: cifra(desde, locale), hasta: cifra(hasta, locale) });
  }
  const partes = def.parametros
    .map((p) => {
      const v = leer(p.nombre);
      if (Array.isArray(v)) return enLista(v.map((s) => sectores[String(s)] ?? nombres[String(s)] ?? String(s)), locale);
      if (typeof v !== "number") return v == null ? "" : String(v);
      return cifra(v, locale) + (def.unidad || (PORCENTAJES.has(def.clave) ? "\u00A0%" : ""));
    })
    .filter(Boolean);
  const tipo = def.parametros[0]?.tipo;
  if (partes.length !== 1 || tipo === "sectores" || tipo === "empresas") return partes.join(", ");
  return t(def.tope || MAXIMOS.has(def.clave) ? "builder_regla_maximo" : "builder_regla_minimo", { valor: partes[0] ?? "" });
}

type Props = {
  ficha: FichaApi;
  catalogo: CatalogoFicha | null;
  locale: "es" | "en";
  puedeCopiar: boolean;
  ocupado: boolean;
  onCopiar: () => void;
};

/** Pestaña Metodología de la ficha (maqueta R17-R18): casa, privada o receta completa. */
export function MetodologiaFicha({ ficha, catalogo, locale, puedeCopiar, ocupado, onCopiar }: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const casa = (ficha.casa_metodologia ?? null) as CasaMetodologia | null;

  if (casa) {
    return (
      <View style={styles.raiz}>
        <Text style={[styles.fraseCasa, { color: color.ink2 }]}>{casa.resumen}</Text>
        {casa.pasos.length > 0 ? (
          <View>
            {casa.pasos.map((p, i) => (
              <View key={p.titulo} style={[styles.paso, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
                <Text style={[styles.numPaso, { color: color.accent }]}>{i + 1}</Text>
                <View style={styles.pasoTexto}>
                  <Text style={[styles.pasoTitulo, { color: color.ink }]}>{p.titulo}</Text>
                  {p.texto ? <Text style={[styles.pasoDesc, { color: color.muted }]}>{p.texto}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        ) : (
          <Pie>{t("ficha_pasos_privados")}</Pie>
        )}
      </View>
    );
  }

  const receta = ficha.receta;
  if (!receta) {
    return <BloquePrivado titulo={t("app_ficha_privada_metodo_t")} texto={t("app_ficha_privada_d")} />;
  }

  const pesosObj = (receta.pesos ?? {}) as Record<string, number>;
  const pesos = Object.entries(pesosObj).filter(([k, v]) => v > 0 && k !== "pregunta");
  const totalPesos = pesos.reduce((a, [, b]) => a + b, 0) || 1;
  const sinSector = Number(receta.max_por_sector) === 0;
  const cadaMes = ficha.cada_dia_1;
  const reglas = (receta.reglas ?? []) as { clave: string; params?: Record<string, unknown> }[];
  const excluidas = receta.excluidas ?? [];
  const nombres = receta.nombres ?? {};

  const filasCartera: { clave: string; etiqueta: string; valor: string }[] = [
    { clave: "n", etiqueta: t("ficha_empresas"), valor: t("ficha_hasta", { count: receta.n_empresas }) },
    {
      clave: "rep",
      etiqueta: t("ficha_reparto"),
      valor: receta.reparto === "igual" ? t("strategies_equal_weights") : t("strategies_score_weights"),
    },
    {
      clave: "sec",
      etiqueta: t("ficha_por_sector"),
      valor: sinSector ? t("ficha_sin_limite") : t("ficha_max_sector", { count: receta.max_por_sector }),
    },
    ...(cadaMes
      ? [{ clave: "mes", etiqueta: t("ficha_cada_mes"), valor: cadaMes === "mantener" ? t("ficha_se_mantiene") : t("ficha_se_revisa") }]
      : []),
    ...(excluidas.length > 0
      ? [{ clave: "exc", etiqueta: t("app_ficha_quitadas_por_ti"), valor: excluidas.map((tk) => nombres[tk] ?? tk).join(", ") }]
      : []),
  ];

  return (
    <View style={styles.raiz}>
      {catalogo && (
        <View style={styles.manifiesto}>
          <TextoEstrategia
            reglas={reglas.map((r) => ({ clave: r.clave, params: r.params ?? {} }))}
            catalogo={catalogo.reglas}
            sectores={catalogo.sectores}
            nombres={nombres}
            pesos={pesosObj}
            nEmpresas={receta.n_empresas}
            reparto={receta.reparto}
            maxPorSector={receta.max_por_sector}
            cadaDia1={cadaMes}
            tamano="normal"
          />
        </View>
      )}

      <View style={styles.seccion}>
        <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("app_ficha_reglas_h")}</Text>
        {reglas.length === 0 ? (
          <Text style={[styles.subVacio, { color: color.muted }]}>{t("app_ficha_sin_filtros")}</Text>
        ) : (
          reglas.map((r, i) => {
            const def = catalogo?.reglas.find((d) => d.clave === r.clave);
            const valor = catalogo && def && def.parametros.length > 0
              ? valorReglaTexto(def, r.params ?? {}, catalogo.sectores, nombres, t, locale)
              : undefined;
            return (
              <View key={`${r.clave}-${i}`} style={[styles.filaPlana, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
                <Text style={[styles.filaTitulo, { color: color.ink }]}>{def?.titulo ?? r.clave}</Text>
                {valor ? <Text style={[styles.filaValor, { color: color.muted }]}>{valor}</Text> : null}
              </View>
            );
          })
        )}
      </View>

      {pesos.length > 0 && (
        <View style={styles.seccion}>
          <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("app_ficha_que_pesa_h")}</Text>
          <View style={styles.emb}>
            {pesos.map(([k, v]) => {
              const pct = Math.round((v * 100) / totalPesos);
              const ancho = Math.min(100, Math.round(pct * 1.6));
              return (
                <View key={k} style={styles.embFila}>
                  <Text style={[styles.embNum, { color: color.ink }]}>{pct}{"\u00A0"}%</Text>
                  <View style={styles.embPista}>
                    <View style={[styles.embBarra, { width: `${ancho}%`, backgroundColor: color.surface2 }]} />
                    <Text style={[styles.embTexto, { color: color.ink2 }]}>
                      {ETIQUETA_PESO[k] ? t(ETIQUETA_PESO[k]) : k}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      )}

      <View style={styles.seccion}>
        <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("app_ficha_cartera_h")}</Text>
        {filasCartera.map((fila) => (
          <View key={fila.clave} style={[styles.filaPlana, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}>
            <Text style={[styles.filaTitulo, { color: color.ink }]}>{fila.etiqueta}</Text>
            <Text numberOfLines={2} style={[styles.filaValor, { color: color.muted }]}>{fila.valor}</Text>
          </View>
        ))}
        <Pie>{t("ficha_revision_pie")}</Pie>
      </View>

      {puedeCopiar && (
        <View style={styles.bloqueCopiar}>
          <Boton secundario texto={t("strategies_copy_adjust")} deshabilitado={ocupado} onPress={onCopiar} />
        </View>
      )}
      {!ficha.casa && <Pie>{t("strategies_user_strategy_disclaimer")}</Pie>}
    </View>
  );
}

/** Estado privado de Cartera o Metodología (maqueta R23): titular y frase sin icono decorativo. */
export function BloquePrivado({ titulo, texto }: { titulo: string; texto: string }) {
  const { color } = useTema();
  return (
    <View style={styles.privado}>
      <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{titulo}</Text>
      <Text style={[styles.privadoTexto, { color: color.ink2 }]}>{texto}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { gap: 18 },
  manifiesto: { marginTop: 4 },
  fraseCasa: { fontSize: 19, lineHeight: 26, fontWeight: "500" },
  paso: { flexDirection: "row", gap: 12, paddingVertical: 12, alignItems: "flex-start" },
  numPaso: { width: 22, textAlign: "right", fontSize: 20, lineHeight: 24, fontWeight: "700", fontVariant: ["tabular-nums"] },
  pasoTexto: { flex: 1, gap: 2 },
  pasoTitulo: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  pasoDesc: { fontSize: 15, lineHeight: 20 },
  seccion: { marginTop: 8, gap: 6 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
  subVacio: { fontSize: 15, lineHeight: 20 },
  filaPlana: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 48, paddingVertical: 10 },
  filaTitulo: { fontSize: 17, lineHeight: 22, flexShrink: 1 },
  filaValor: { fontSize: 16, lineHeight: 21, textAlign: "right", flexShrink: 1, fontVariant: ["tabular-nums"] },
  emb: { gap: 9, marginTop: 4 },
  embFila: { flexDirection: "row", alignItems: "center", gap: 12 },
  embNum: { width: 58, textAlign: "right", fontSize: 17, lineHeight: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
  embPista: { flex: 1, position: "relative", justifyContent: "center", minHeight: 34, borderRadius: 7, overflow: "hidden" },
  embBarra: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 7 },
  embTexto: { paddingVertical: 7, paddingHorizontal: 10, fontSize: 15, lineHeight: 20 },
  bloqueCopiar: { marginTop: 4 },
  privado: { paddingTop: 6, gap: 8 },
  privadoTexto: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
});
