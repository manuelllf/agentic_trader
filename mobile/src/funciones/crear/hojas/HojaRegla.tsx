import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { dineroMillones, type IdiomaFrase } from "@/compartido/estrategia/frase";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Deslizador } from "@/compartido/ui/Deslizador";
import { Hoja } from "@/compartido/ui/Hoja";
import { Segmento } from "@/compartido/ui/Segmento";
import { MAXIMOS, PORCENTAJES, cifra, extremos, posicionHistograma, valorRegla, type Idioma } from "../modelo/receta";
import type { Catalogo, Mercado, ParametroRegla, PreviewSeleccion, ReglaCatalogo, ReglaElegida } from "../modelo/tipos";

const BANDAS = [
  { clave: "pequenas", desde: 300, hasta: 2000 },
  { clave: "medianas", desde: 2000, hasta: 10000 },
  { clave: "grandes", desde: 10000, hasta: 5000000 },
] as const;

type Props = {
  catalogo: Catalogo;
  mercado: Mercado | null;
  previa: PreviewSeleccion | null;
  reglas: ReglaElegida[];
  indice: number | null;
  nombres: Record<string, string>;
  alCerrar: () => void;
  alCambiarReglas: (reglas: ReglaElegida[], texto?: string) => void;
};

/** Hoja de ajuste de una regla: valor, impacto, histograma, controles y «Quitar regla» (maqueta HOJ.regla). */
export function HojaRegla({ catalogo, mercado, previa, reglas, indice, nombres, alCerrar, alCambiarReglas }: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const aviso = useToast();

  const regla = indice !== null ? reglas[indice] : undefined;
  const def = regla ? catalogo.reglas.find((c) => c.clave === regla.clave) : undefined;
  const visible = !!(regla && def);

  const cambiar = (params: Record<string, unknown>) => {
    if (indice === null) return;
    alCambiarReglas(reglas.map((x, i) => (i === indice ? { ...x, params: { ...x.params, ...params } } : x)));
  };

  const quitar = () => {
    if (indice === null) return;
    alCambiarReglas(reglas.filter((_, i) => i !== indice), t("app_crear_regla_quitada"));
    alCerrar();
  };

  const stats = regla ? mercado?.reglas?.[regla.clave] : undefined;
  const impacto = regla ? previa?.por_regla?.find((p) => p.clave === regla.clave) : undefined;
  const esTamano = def?.clave === "tamano" || def?.forma === "tamano";
  const esListaEmpresas = def?.forma === "lista" || def?.forma === "empresas" || Array.isArray(regla?.params.empresas);
  const esSectores = def?.forma === "sectores" || def?.parametros[0]?.tipo === "sectores";

  const textoAyuda = def?.ayuda
    ? def.ayuda
    : regla
      ? `${t(`builder_regla_${regla.clave}_mide`)} ${t(`builder_regla_${regla.clave}_calculo`)}`
      : "";

  return (
    <Hoja visible={visible} titulo={def?.titulo ?? ""} onCerrar={alCerrar}>
      {regla && def ? (
        <View style={styles.cuerpo}>
          <View style={{ gap: 2 }}>
            <Text style={[styles.valor, { color: color.ink }]}>
              {valorRegla(def, regla, catalogo.sectores, t, idioma)}
            </Text>
            {impacto ? (
              <Text style={[styles.sub, { color: color.muted }]}>
                {t("app_crear_impacto", { sola: cifra(impacto.sola, idioma), sin: cifra(impacto.sin_ella, idioma) })}
              </Text>
            ) : null}
          </View>

          {!esSectores && !esListaEmpresas && def.parametros.length > 0 && stats ? (
            <Histograma barras={stats.histograma} rango={rangoHistograma(regla, def)} />
          ) : null}

          {esTamano ? (
            <ControlesTamano regla={regla} def={def} idioma={idioma} cambiar={cambiar} />
          ) : esListaEmpresas ? (
            <ControlesEmpresas
              regla={regla}
              def={def}
              nombres={nombres}
              cambiar={cambiar}
              alUltimo={() => aviso.mostrar({ texto: t("app_crear_deja_al_menos_una") })}
            />
          ) : esSectores ? (
            <ControlesSectores regla={regla} def={def} sectores={catalogo.sectores} cambiar={cambiar} />
          ) : (
            def.parametros.map((p) => (
              <ControlNumero key={p.nombre} p={p} regla={regla} def={def} idioma={idioma} cambiar={cambiar} />
            ))
          )}

          <View style={styles.ayuda}>
            <Text style={[styles.frase, { color: color.ink2 }]}>
              <Text style={{ fontWeight: "700", color: color.ink }}>{t("builder_regla_que_mide")}. </Text>
              {textoAyuda}
            </Text>
            {stats && stats.cobertura < 100 ? (
              <Text style={[styles.sub, { color: color.muted }]}>
                {t("builder_reglas_cobertura", { count: stats.cobertura })}
              </Text>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={quitar}
            style={({ pressed }) => [styles.quitar, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.quitarTexto, { color: color.bad }]}>{t("builder_regla_quitar")}</Text>
          </Pressable>
        </View>
      ) : null}
    </Hoja>
  );
}

function ControlesTamano({ regla, def, idioma, cambiar }: {
  regla: ReglaElegida; def: ReglaCatalogo; idioma: IdiomaFrase; cambiar: (p: Record<string, unknown>) => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  return (
    <View style={{ gap: 12 }}>
      <Segmento
        opciones={BANDAS.map((b) => ({ valor: b.clave, texto: t(`builder_banda_${b.clave}`) }))}
        valor={BANDAS.find((b) => Number(regla.params.desde) === b.desde && Number(regla.params.hasta) === b.hasta)?.clave ?? null}
        alElegir={(v) => {
          const banda = BANDAS.find((b) => b.clave === v);
          if (banda) cambiar({ desde: banda.desde, hasta: banda.hasta });
        }}
      />
      {def.parametros.map((p) => {
        const valores = p.valores ?? [];
        const actual = Number(regla.params[p.nombre] ?? p.defecto);
        const tope = p.nombre === "hasta" && actual >= (valores.at(-1) ?? 5000000);
        return (
          <View key={p.nombre} style={{ gap: 4 }}>
            <View style={styles.filaEntre}>
              <Text style={{ color: color.muted, fontSize: 15 }}>
                {t(p.nombre === "desde" ? "builder_tamano_desde" : "builder_tamano_hasta")}
              </Text>
              <Text style={{ color: color.ink, fontSize: 15, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
                {tope ? t("builder_tamano_sin_tope") : dineroMillones(actual, idioma)}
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
    </View>
  );
}

function ControlesEmpresas({ regla, def, nombres, cambiar, alUltimo }: {
  regla: ReglaElegida; def: ReglaCatalogo; nombres: Record<string, string>;
  cambiar: (p: Record<string, unknown>) => void; alUltimo: () => void;
}) {
  const { color } = useTema();
  const actuales = Array.isArray(regla.params.empresas) ? regla.params.empresas.map(String) : [];
  const opciones = new Map<string, string>();
  for (const e of def.empresas ?? []) opciones.set(e.ticker, e.nombre);
  for (const ticker of actuales) {
    if (!opciones.has(ticker)) opciones.set(ticker, nombres[ticker] ?? ticker);
  }
  const ordenadas = [...opciones.entries()].sort((a, b) => a[1].localeCompare(b[1]));

  return (
    <View>
      {ordenadas.map(([ticker, nombre], idx) => {
        const marcada = actuales.includes(ticker);
        return (
          <Pressable
            key={ticker}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: marcada }}
            onPress={() => {
              const siguiente = marcada ? actuales.filter((x) => x !== ticker) : [...actuales, ticker];
              if (siguiente.length === 0) { alUltimo(); return; }
              cambiar({ empresas: siguiente });
            }}
            style={[
              styles.filaCheck,
              idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
            ]}
          >
            <Text style={{ color: color.ink, fontSize: 17, flex: 1 }}>{nombre}</Text>
            <View
              style={[
                styles.radio,
                marcada
                  ? { borderColor: color.accent, borderWidth: 7 }
                  : { borderColor: color.line2, borderWidth: 2 },
              ]}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

function ControlesSectores({ regla, def, sectores, cambiar }: {
  regla: ReglaElegida; def: ReglaCatalogo; sectores: Record<string, string>;
  cambiar: (p: Record<string, unknown>) => void;
}) {
  const { color } = useTema();
  const nombreParam = def.parametros[0]?.nombre ?? "sectores";
  const actuales = Array.isArray(regla.params[nombreParam]) ? (regla.params[nombreParam] as string[]) : [];
  return (
    <View>
      {Object.entries(sectores).map(([clave, etiqueta], idx) => {
        const marcada = actuales.includes(clave);
        return (
          <Pressable
            key={clave}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: marcada }}
            onPress={() => cambiar({ [nombreParam]: marcada ? actuales.filter((s) => s !== clave) : [...actuales, clave] })}
            style={[
              styles.filaCheck,
              idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
            ]}
          >
            <Text style={{ color: color.ink, fontSize: 17, flex: 1 }}>{etiqueta}</Text>
            <View
              style={[
                styles.radio,
                marcada
                  ? { borderColor: color.accent, borderWidth: 7 }
                  : { borderColor: color.line2, borderWidth: 2 },
              ]}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

function ControlNumero({ p, regla, def, idioma, cambiar }: {
  p: ParametroRegla; regla: ReglaElegida; def: ReglaCatalogo; idioma: Idioma;
  cambiar: (params: Record<string, unknown>) => void;
}) {
  const { color } = useTema();
  const { min, max } = extremos(p);
  const unidad = def.unidad ? ` ${def.unidad.trim()}` : (PORCENTAJES.has(regla.clave) ? " %" : "");
  return (
    <View style={{ gap: 4 }}>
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
      <View style={styles.filaEntre}>
        <Text style={{ color: color.muted, fontSize: 13 }}>{cifra(min, idioma)}{unidad}</Text>
        <Text style={{ color: color.muted, fontSize: 13 }}>{cifra(max, idioma)}{unidad}</Text>
      </View>
    </View>
  );
}

function rangoHistograma(regla: ReglaElegida, def: ReglaCatalogo): { desde: number; hasta: number } {
  if (regla.clave === "tamano" || def.forma === "tamano") {
    const pDesde = def.parametros.find((p) => p.nombre === "desde");
    const pHasta = def.parametros.find((p) => p.nombre === "hasta");
    if (!pDesde || !pHasta) return { desde: 0, hasta: 1 };
    const { min } = extremos(pDesde);
    const { max } = extremos(pHasta);
    return {
      desde: posicionHistograma(Number(regla.params.desde ?? pDesde.defecto ?? min), min, max, true),
      hasta: posicionHistograma(Number(regla.params.hasta ?? pHasta.defecto ?? max), min, max, true),
    };
  }
  const p = def.parametros[0];
  if (!p) return { desde: 0, hasta: 1 };
  const { min, max } = extremos(p);
  const pos = posicionHistograma(Number(regla.params[p.nombre] ?? p.defecto ?? min), min, max, false);
  const esTope = def.tope ?? MAXIMOS.has(regla.clave);
  return esTope ? { desde: 0, hasta: pos } : { desde: pos, hasta: 1 };
}

function Histograma({ barras, rango }: { barras: number[]; rango: { desde: number; hasta: number } }) {
  const { color } = useTema();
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
                height: `${Math.max(8, Math.sqrt(n / max) * 100)}%`,
                backgroundColor: pasa ? color.accent : color.line2,
                opacity: pasa ? 1 : 0.45,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  cuerpo: { gap: 14 },
  valor: { fontSize: 32, lineHeight: 38, fontWeight: "700", letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
  sub: { fontSize: 15, lineHeight: 20 },
  filaEntre: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  filaCheck: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 46, paddingVertical: 8 },
  radio: { width: 24, height: 24, borderRadius: 12 },
  histograma: { height: 72, flexDirection: "row", alignItems: "flex-end", gap: 2, marginTop: 4 },
  barra: { flex: 1, borderRadius: 2 },
  ayuda: { gap: 6, marginTop: 6 },
  frase: { fontSize: 17, lineHeight: 24 },
  quitar: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  quitarTexto: { fontSize: 17, fontWeight: "600" },
});
