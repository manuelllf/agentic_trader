import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Deslizador } from "@/compartido/ui/Deslizador";
import { Hoja } from "@/compartido/ui/Hoja";
import { Lista } from "@/compartido/ui/Lista";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Segmento } from "@/compartido/ui/Segmento";
import { Bloque } from "./CarteraViva";
import { MAXIMOS, PORCENTAJES, cifra, extremos, posicionHistograma, valorRegla, type Idioma } from "../modelo/receta";
import type { Catalogo, Mercado, ParametroRegla, PreviewSeleccion, ReglaCatalogo, ReglaElegida } from "../modelo/tipos";

// Bandas de tamaño por capitalización, en millones de dólares (copia de la web).
const BANDAS = [
  { clave: "pequenas", desde: 300, hasta: 2000 },
  { clave: "medianas", desde: 2000, hasta: 10000 },
  { clave: "grandes", desde: 10000, hasta: 5000000 },
] as const;

type Props = {
  catalogo: Catalogo;
  mercado: Mercado | null;
  reglas: ReglaElegida[];
  previa: PreviewSeleccion | null;
  alCambiarReglas: (reglas: ReglaElegida[], textoDeshacer: string) => void;
};

/** Paso Reglas: las condiciones que tienen que cumplir las empresas. Una regla se toca para ajustarla. */
export function PasoReglas({ catalogo, mercado, reglas, previa, alCambiarReglas }: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const [abierta, setAbierta] = useState<string | null>(null);
  const [anadiendo, setAnadiendo] = useState(false);
  const cumplen = previa?.cumplen_reglas ?? null;
  const total = previa?.evaluadas ?? null;

  return (
    <View style={{ gap: 14 }}>
      {cumplen !== null && total !== null ? (
        <Text accessibilityRole="text" style={{ color: color.muted, fontSize: medidas.infoSize }}>
          {t("app_crear_cumplen", { n: cifra(cumplen, idioma), total: cifra(total, idioma) })}
        </Text>
      ) : null}

      <Bloque titulo={t("builder_reglas_tuyas")}>
        <Lista>
          {reglas.map((r) => {
            const def = catalogo.reglas.find((c) => c.clave === r.clave);
            if (!def) return null;
            return (
              <Fila
                key={r.clave}
                titulo={def.titulo}
                subtitulo={valorRegla(def, r, catalogo.sectores, t, idioma) || undefined}
                final={<Chevron />}
                alPulsar={() => setAbierta(r.clave)}
              />
            );
          })}
          <Fila
            titulo={t("builder_add_rule_cell")}
            inicio={<Text style={{ color: color.accent, fontSize: 22, width: 22, textAlign: "center" }}>+</Text>}
            alPulsar={() => setAnadiendo(true)}
          />
        </Lista>
      </Bloque>

      {reglas.length === 0 ? <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("builder_no_rules_all_pass")}</Text> : null}

      <HojaRegla
        catalogo={catalogo}
        mercado={mercado}
        previa={previa}
        reglas={reglas}
        clave={abierta}
        idioma={idioma}
        alCerrar={() => setAbierta(null)}
        alCambiarReglas={alCambiarReglas}
      />
      <HojaAnadir
        visible={anadiendo}
        catalogo={catalogo}
        mercado={mercado}
        reglas={reglas}
        alCerrar={() => setAnadiendo(false)}
        alAnadir={(clave) => {
          setAnadiendo(false);
          // Espera al cierre del modal de añadir antes de presentar la hoja de la regla en iOS.
          setTimeout(() => setAbierta(clave), 0);
        }}
        alCambiarReglas={alCambiarReglas}
      />
    </View>
  );
}

/** Una regla: su valor, el reparto de las empresas, los ajustes y qué mide. */
function HojaRegla({ catalogo, mercado, previa, reglas, clave, idioma, alCerrar, alCambiarReglas }: {
  catalogo: Catalogo;
  mercado: Mercado | null;
  previa: PreviewSeleccion | null;
  reglas: ReglaElegida[];
  clave: string | null;
  idioma: Idioma;
  alCerrar: () => void;
  alCambiarReglas: (reglas: ReglaElegida[], textoDeshacer: string) => void;
}) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const regla = clave ? reglas.find((x) => x.clave === clave) : undefined;
  const def = regla ? catalogo.reglas.find((c) => c.clave === regla.clave) : undefined;
  const visible = !!(regla && def);

  return (
    <Hoja visible={visible} titulo={def?.titulo ?? ""} onCerrar={alCerrar}>
      {regla && def ? (
        <ContenidoRegla
          regla={regla}
          def={def}
          reglas={reglas}
          catalogo={catalogo}
          mercado={mercado}
          previa={previa}
          idioma={idioma}
          alCambiarReglas={(nuevas) => alCambiarReglas(nuevas, t("app_crear_regla_cambiada"))}
          alQuitar={() => {
            alCambiarReglas(reglas.filter((e) => e.clave !== regla.clave), t("app_crear_regla_quitada"));
            alCerrar();
          }}
          color={color}
          medidas={medidas}
        />
      ) : null}
    </Hoja>
  );
}

function ContenidoRegla({ regla, def, reglas, catalogo, mercado, previa, idioma, alCambiarReglas, alQuitar, color, medidas }: {
  regla: ReglaElegida;
  def: ReglaCatalogo;
  reglas: ReglaElegida[];
  catalogo: Catalogo;
  mercado: Mercado | null;
  previa: PreviewSeleccion | null;
  idioma: Idioma;
  alCambiarReglas: (reglas: ReglaElegida[]) => void;
  alQuitar: () => void;
  color: ReturnType<typeof useTema>["color"];
  medidas: ReturnType<typeof useTema>["medidas"];
}) {
  const t = useTranslations();
  const stats = mercado?.reglas?.[regla.clave];
  const impacto = previa?.por_regla?.find((p) => p.clave === regla.clave);
  const primero = def.parametros[0];
  const cambiar = (params: Record<string, unknown>) => alCambiarReglas(
    reglas.map((x) => (x.clave === regla.clave ? { ...x, params: { ...x.params, ...params } } : x)),
  );
  const conPorcentaje = (v: number) => cifra(v, idioma) + (PORCENTAJES.has(regla.clave) ? " %" : "");

  return (
    <View style={{ gap: 16 }}>
      <Text style={{ color: color.ink, fontSize: 26, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
        {valorRegla(def, regla, catalogo.sectores, t, idioma)}
      </Text>
      {impacto ? (
        <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>
          {t("builder_reglas_impacto", { sola: cifra(impacto.sola, idioma), sin: cifra(impacto.sin_ella, idioma) })}
        </Text>
      ) : null}
      {primero && primero.tipo !== "sectores" && stats ? (
        <Histograma barras={stats.histograma} rango={rangoHistograma(regla, def)} color={color} />
      ) : null}

      {regla.clave === "tamano" ? (
        <>
          <Segmento
            opciones={BANDAS.map((b) => ({ valor: b.clave, texto: t(`builder_banda_${b.clave}`) }))}
            valor={BANDAS.find((b) => Number(regla.params.desde) === b.desde && Number(regla.params.hasta) === b.hasta)?.clave ?? ""}
            alElegir={(v) => {
              const banda = BANDAS.find((b) => b.clave === v);
              if (banda) cambiar({ desde: banda.desde, hasta: banda.hasta });
            }}
          />
          {def.parametros.map((p) => {
            const valores = p.valores ?? [];
            const actual = Number(regla.params[p.nombre] ?? p.defecto);
            const tope = p.nombre === "hasta" && actual >= (valores.at(-1) ?? Infinity);
            return (
              <View key={p.nombre} style={{ gap: 6 }}>
                <View style={styles.fila}>
                  <Text style={{ color: color.ink2, fontSize: medidas.infoSize }}>{t(p.nombre === "desde" ? "builder_tamano_desde" : "builder_tamano_hasta")}</Text>
                  <Text style={{ color: color.ink, fontSize: medidas.infoSize, fontVariant: ["tabular-nums"] }}>
                    {tope ? t("builder_tamano_sin_tope") : `${cifra(actual, idioma)} M$`}
                  </Text>
                </View>
                <Deslizador
                  etiqueta={p.etiqueta}
                  min={0}
                  max={Math.max(0, valores.length - 1)}
                  valor={Math.max(0, valores.indexOf(actual))}
                  alCambiar={(i) => {
                    const v = valores[i];
                    if (v === undefined) return;
                    const params: Record<string, unknown> = { [p.nombre]: v };
                    if (p.nombre === "desde" && v > Number(regla.params.hasta)) params.hasta = v;
                    if (p.nombre === "hasta" && v < Number(regla.params.desde)) params.desde = v;
                    cambiar(params);
                  }}
                />
              </View>
            );
          })}
        </>
      ) : (
        def.parametros.map((p) => (
          <ParametroDeRegla
            key={p.nombre}
            p={p}
            regla={regla}
            sectores={catalogo.sectores}
            conPorcentaje={conPorcentaje}
            cambiar={cambiar}
            color={color}
            medidas={medidas}
          />
        ))
      )}

      <View style={{ gap: 6 }}>
        <Text style={{ color: color.muted, fontSize: 13, fontWeight: "600" }}>{t("builder_regla_que_mide")}</Text>
        <Text style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20 }}>
          {t(`builder_regla_${regla.clave}_mide`)} {t(`builder_regla_${regla.clave}_calculo`)}
        </Text>
        {stats && stats.cobertura < 100 ? (
          <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("builder_reglas_cobertura", { count: stats.cobertura })}</Text>
        ) : null}
      </View>

      <Pressable accessibilityRole="button" onPress={alQuitar} style={styles.quitar}>
        <Text style={{ color: color.bad, fontSize: 17, fontWeight: "600" }}>{t("builder_regla_quitar")}</Text>
      </Pressable>
    </View>
  );
}

/** Un parámetro de regla: deslizador entre sus límites, o los sectores que se marcan. */
function ParametroDeRegla({ p, regla, sectores, conPorcentaje, cambiar, color, medidas }: {
  p: ParametroRegla;
  regla: ReglaElegida;
  sectores: Record<string, string>;
  conPorcentaje: (v: number) => string;
  cambiar: (params: Record<string, unknown>) => void;
  color: ReturnType<typeof useTema>["color"];
  medidas: ReturnType<typeof useTema>["medidas"];
}) {
  if (p.tipo === "sectores") {
    const actuales = (regla.params[p.nombre] as string[] | undefined) ?? [];
    return (
      <View style={{ gap: 4 }}>
        {Object.entries(sectores).map(([k, etiqueta]) => {
          const marcado = actuales.includes(k);
          return (
            <Pressable
              key={k}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: marcado }}
              onPress={() => cambiar({ [p.nombre]: marcado ? actuales.filter((s) => s !== k) : [...actuales, k] })}
              style={[styles.sector, { borderBottomColor: color.line }]}
            >
              <Text style={{ color: color.ink, fontSize: medidas.controlFont }}>{etiqueta}</Text>
              <Text style={{ color: marcado ? color.accent : color.muted, fontSize: 18 }}>{marcado ? "✓" : "○"}</Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  const { min, max } = extremos(p);
  return (
    <View style={{ gap: 6 }}>
      {p.valores ? (
        <Deslizador
          etiqueta={p.etiqueta}
          min={0}
          max={Math.max(0, p.valores.length - 1)}
          valor={Math.max(0, p.valores.indexOf(Number(regla.params[p.nombre] ?? p.defecto)))}
          alCambiar={(i) => {
            const v = p.valores?.[i];
            if (v !== undefined) cambiar({ [p.nombre]: v });
          }}
        />
      ) : (
        <Deslizador
          etiqueta={p.etiqueta}
          min={min}
          max={max}
          paso={Number(p.paso ?? 1)}
          valor={Number(regla.params[p.nombre] ?? p.defecto)}
          alCambiar={(v) => cambiar({ [p.nombre]: v })}
        />
      )}
      <View style={styles.fila}>
        <Text style={{ color: color.muted, fontSize: 13 }}>{conPorcentaje(min)}</Text>
        <Text style={{ color: color.muted, fontSize: 13 }}>{conPorcentaje(max)}</Text>
      </View>
    </View>
  );
}

function rangoHistograma(regla: ReglaElegida, def: ReglaCatalogo): { desde: number; hasta: number } {
  if (regla.clave === "tamano") {
    const pDesde = def.parametros.find((p) => p.nombre === "desde");
    const pHasta = def.parametros.find((p) => p.nombre === "hasta");
    if (!pDesde || !pHasta) return { desde: 0, hasta: 1 };
    const { min } = extremos(pDesde);
    const { max } = extremos(pHasta);
    const d = Number(regla.params.desde ?? pDesde.defecto ?? min);
    const h = Number(regla.params.hasta ?? pHasta.defecto ?? max);
    return {
      desde: posicionHistograma(d, min, max, true),
      hasta: posicionHistograma(h, min, max, true),
    };
  }
  const p = def.parametros[0];
  if (!p) return { desde: 0, hasta: 1 };
  const { min, max } = extremos(p);
  const actual = Number(regla.params[p.nombre] ?? p.defecto ?? min);
  const pos = posicionHistograma(actual, min, max, false);
  return MAXIMOS.has(regla.clave) ? { desde: 0, hasta: pos } : { desde: pos, hasta: 1 };
}

/** Reparto de la regla sobre el mercado: en petróleo las barras que pasan con el valor elegido, en gris el resto. */
function Histograma({ barras, rango, color }: {
  barras: number[];
  rango: { desde: number; hasta: number };
  color: ReturnType<typeof useTema>["color"];
}) {
  const max = Math.max(1, ...barras);
  const total = Math.max(1, barras.length);
  return (
    <View style={styles.histograma} accessible={false}>
      {barras.map((n, i) => {
        const centro = (i + 0.5) / total;
        const pasa = centro >= rango.desde && centro <= rango.hasta;
        return (
          <View
            key={i}
            style={[
              styles.barra,
              {
                height: `${Math.max(4, Math.sqrt(n / max) * 100)}%`,
                backgroundColor: pasa ? color.accent : color.line2,
                opacity: pasa ? 0.9 : 0.4,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

/** Añadir una regla: buscar en el catálogo, agrupado como en la web. */
function HojaAnadir({ visible, catalogo, mercado, reglas, alCerrar, alAnadir, alCambiarReglas }: {
  visible: boolean;
  catalogo: Catalogo;
  mercado: Mercado | null;
  reglas: ReglaElegida[];
  alCerrar: () => void;
  alAnadir: (clave: string) => void;
  alCambiarReglas: (reglas: ReglaElegida[], textoDeshacer: string) => void;
}) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const [busca, setBusca] = useState("");
  const [buscaDiferida, setBuscaDiferida] = useState("");
  useEffect(() => {
    const espera = setTimeout(() => setBuscaDiferida(busca), 150);
    return () => clearTimeout(espera);
  }, [busca]);

  const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const consulta = normalizar(buscaDiferida.trim());
  const disponibles = catalogo.reglas.filter((r) => r.ofrecida !== false
    && !reglas.some((e) => e.clave === r.clave)
    && normalizar(`${r.titulo} ${r.grupo ?? ""} ${t(`builder_grupo_${r.grupo ?? "otros"}`)}`).includes(consulta));
  const grupos = Array.from(new Set(disponibles.map((r) => r.grupo ?? "otros")));

  const anadir = (r: ReglaCatalogo) => {
    const params = Object.fromEntries(r.parametros
      .filter((p) => p.tipo === "sectores" || p.defecto !== null)
      .map((p) => [p.nombre, p.tipo === "sectores" ? [] : p.defecto]));
    alCambiarReglas([...reglas, { clave: r.clave, params }], t("app_crear_regla_anadida"));
    alAnadir(r.clave);
  };

  return (
    <Hoja visible={visible} titulo={t("builder_anadir_titulo")} onCerrar={() => { setBusca(""); alCerrar(); }}>
      <TextInput
        value={busca}
        onChangeText={setBusca}
        maxLength={300}
        autoCorrect={false}
        placeholder={t("builder_reglas_busca")}
        placeholderTextColor={color.muted}
        accessibilityLabel={t("builder_reglas_busca")}
        style={[styles.buscar, { color: color.ink, backgroundColor: color.surface, borderRadius: medidas.controlRadius }]}
      />
      <View style={{ gap: 14 }}>
        {grupos.map((grupo) => (
          <Bloque key={grupo} titulo={t(`builder_grupo_${grupo}`)}>
            <Lista>
              {disponibles.filter((r) => (r.grupo ?? "otros") === grupo).map((r) => (
                <Fila
                  key={r.clave}
                  titulo={r.titulo}
                  final={mercado?.reglas?.[r.clave] ? <Text style={{ color: color.muted, fontVariant: ["tabular-nums"] }}>{cifra(mercado.reglas[r.clave]?.sola ?? 0, idioma)}</Text> : undefined}
                  alPulsar={() => anadir(r)}
                />
              ))}
            </Lista>
          </Bloque>
        ))}
        {disponibles.length === 0 ? <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("builder_no_matching_filters")}</Text> : null}
      </View>
    </Hoja>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sector: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth },
  histograma: { height: 56, flexDirection: "row", alignItems: "flex-end", gap: 2 },
  barra: { flex: 1, borderRadius: 2, opacity: 0.8 },
  quitar: { minHeight: 44, justifyContent: "center", alignItems: "center" },
  buscar: { minHeight: 44, paddingHorizontal: 14, fontSize: 17 },
});
