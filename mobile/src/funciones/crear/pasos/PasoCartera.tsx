import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Segmento } from "@/compartido/ui/Segmento";
import { Hoja } from "@/compartido/ui/Hoja";
import { useBuscarUniverso, usePorQue } from "../consultas/crear";
import { textoAviso } from "../modelo/avisos";
import { porcentajeSimple } from "../modelo/receta";
import type { EmpresaBusqueda, PreviewSeleccion, Receta } from "../modelo/tipos";
import { Bloque, ListaElegidas } from "./CarteraViva";
import { HojaEmpresa } from "./HojaEmpresa";

const ESPERA_BUSQUEDA = 200;

/** Fila que abre una hoja con las opciones y marca la elegida. */
function OpcionFila({ titulo, valor, opciones, elegida, alElegir }: {
  titulo: string; valor: string; opciones: { clave: string; texto: string }[]; elegida: string; alElegir: (clave: string) => void;
}) {
  const { color, medidas } = useTema();
  const t = useTranslations();
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setAbierta(true)} style={styles.opcion}>
        <Text style={{ flex: 1, color: color.ink, fontSize: medidas.controlFont, fontWeight: "600" }}>{titulo}</Text>
        <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{valor} ›</Text>
      </Pressable>
      <Hoja visible={abierta} titulo={titulo} accion={t("builder_listo")} onCerrar={() => setAbierta(false)}>
        <Lista>
          {opciones.map((o) => (
            <Pressable key={o.clave} accessibilityRole="radio" accessibilityState={{ checked: o.clave === elegida }} onPress={() => { alElegir(o.clave); setAbierta(false); }} style={styles.opcion}>
              <Text style={{ flex: 1, color: color.ink, fontSize: medidas.controlFont }}>{o.texto}</Text>
              {o.clave === elegida ? <Text style={{ color: color.accent, fontSize: 17, fontWeight: "700" }}>✓</Text> : null}
            </Pressable>
          ))}
        </Lista>
      </Hoja>
    </>
  );
}

type Props = {
  previa: PreviewSeleccion | null;
  cargando: boolean;
  receta: Receta;
  excluidas: string[];
  alExcluir: (ticker: string) => void;
  alRecuperar: (ticker: string) => void;
  cadaDia1: "revisar" | "mantener";
  alCambiarCadaDia1: (valor: "revisar" | "mantener") => void;
  irReglas: () => void;
  sectores: Record<string, string>;
  opcionesN: number[];
  opcionesReparto: string[];
  nEmpresas: number;
  reparto: string;
  maxPorSector: number;
  alCambiarConfig: (cambios: { n_empresas?: number; reparto?: string; max_por_sector?: number }) => void;
};

type Perfil = {
  cartera: Record<string, string | number | null>;
  mercado: Record<string, string | number | null>;
  sectores: { sector: string | null; peso: number; cuota_mercado: number }[];
};
const METRICAS_PERFIL = ["per", "margen_operativo", "crecimiento", "dividendo_medio", "beta"] as const;

/** Paso Cartera: las empresas que entrarían hoy. Se cambian, se recuperan y se pregunta por cualquiera. */
export function PasoCartera({ previa, cargando, receta, excluidas, alExcluir, alRecuperar, cadaDia1, alCambiarCadaDia1, irReglas, sectores, opcionesN, opcionesReparto, nEmpresas, reparto, maxPorSector, alCambiarConfig }: Props) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const [empresa, setEmpresa] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [consulta, setConsulta] = useState("");
  const [porQue, setPorQue] = useState<{ ticker: string; nombre: string; texto: string } | null>(null);
  const resultados = useBuscarUniverso(consulta);
  const preguntar = usePorQue();

  useEffect(() => {
    const espera = setTimeout(() => setConsulta(busca), ESPERA_BUSQUEDA);
    return () => clearTimeout(espera);
  }, [busca]);

  if (!previa) return <ActivityIndicator color={color.muted} style={{ paddingVertical: 32 }} />;

  const sinReglas = receta.reglas.length === 0;
  const avisos = (previa.avisos ?? []).map((a) => textoAviso(a, t, (n) => porcentajeSimple(n, locale))).filter((x): x is string => !!x);
  const lista: EmpresaBusqueda[] = (resultados.data ?? []).filter((e) => !previa.elegidas.some((x) => x.ticker === e.ticker));

  const elegirEmpresa = (emp: EmpresaBusqueda) => {
    setBusca(emp.nombre ?? emp.ticker);
    setConsulta("");
    preguntar.mutate({ receta, ticker: emp.ticker }, {
      onSuccess: (texto) => setPorQue({ ticker: emp.ticker, nombre: emp.nombre ?? emp.ticker, texto }),
    });
  };

  const perfil = (previa?.perfil ?? null) as Perfil | null;
  const etiquetaReparto = (r: string) => (r === "igual" ? t("builder_equal_weights") : t("builder_reparto_nota_largo"));
  const formato = (valor: string | number | null, clave: string) => {
    if (valor === null || valor === undefined || valor === "") return "–";
    const n = Number(valor);
    if (Number.isNaN(n)) return "–";
    if (clave === "per" || clave === "beta") return n.toLocaleString(locale, { maximumFractionDigits: clave === "beta" ? 2 : 1 });
    return porcentajeSimple(n, locale);
  };

  return (
    <View style={{ gap: 18, opacity: cargando ? 0.6 : 1 }}>
      <Lista>
        <OpcionFila titulo={t("builder_cartera_empresas")} valor={String(nEmpresas)} opciones={opcionesN.map((n) => ({ clave: String(n), texto: String(n) }))} elegida={String(nEmpresas)} alElegir={(c) => alCambiarConfig({ n_empresas: Number(c) })} />
        <OpcionFila titulo={t("builder_cartera_reparto")} valor={etiquetaReparto(reparto)} opciones={opcionesReparto.map((r) => ({ clave: r, texto: etiquetaReparto(r) }))} elegida={reparto} alElegir={(c) => alCambiarConfig({ reparto: c })} />
        <OpcionFila titulo={t("builder_max_per_sector")} valor={maxPorSector === 0 ? t("builder_cartera_sin_limite") : String(maxPorSector)} opciones={[0, 1, 2, 3].map((n) => ({ clave: String(n), texto: n === 0 ? t("builder_cartera_sin_limite") : String(n) }))} elegida={String(maxPorSector)} alElegir={(c) => alCambiarConfig({ max_por_sector: Number(c) })} />
      </Lista>

      {previa.estado !== "disponible" && previa.mensaje ? (
        <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{previa.mensaje}</Text>
      ) : null}

      {sinReglas ? (
        <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("builder_no_rules_all_pass")}</Text>
      ) : null}

      <Bloque titulo={t("builder_cartera_tuya")}>
        {previa.elegidas.length === 0 ? (
          <Text style={{ color: color.muted, fontSize: medidas.infoSize, paddingHorizontal: 4 }}>{t("builder_cartera_ninguna")}</Text>
        ) : (
          <ListaElegidas elegidas={previa.elegidas} sectores={sectores} nEmpresas={nEmpresas} alQuitar={alExcluir} alElegir={setEmpresa} />
        )}
        {avisos.map((texto) => (
          <Text key={texto} style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20, paddingHorizontal: 4 }}>{texto}</Text>
        ))}
      </Bloque>

      {perfil && previa && previa.elegidas.length > 0 ? (
        <Bloque titulo={t("builder_cartera_frente")}>
          <Lista>
            <View style={styles.perfilCab}>
              <Text style={{ flex: 1 }} />
              <Text style={[styles.perfilCol, { color: color.muted }]}>{t("builder_cartera_tuya")}</Text>
              <Text style={[styles.perfilCol, { color: color.muted }]}>{t("builder_cartera_mercado")}</Text>
            </View>
            {METRICAS_PERFIL.map((k) => (
              <View key={k} style={styles.perfilFila}>
                <Text style={{ flex: 1, color: color.ink2, fontSize: medidas.infoSize }}>{t(`builder_cartera_${k}`)}</Text>
                <Text style={[styles.perfilCol, { color: color.ink, fontVariant: ["tabular-nums"] }]}>{formato(perfil.cartera[k] ?? null, k)}</Text>
                <Text style={[styles.perfilCol, { color: color.muted, fontVariant: ["tabular-nums"] }]}>{formato(perfil.mercado[k] ?? null, k)}</Text>
              </View>
            ))}
            {perfil.sectores.map((s) => (
              <View key={s.sector ?? "sin"} style={styles.perfilFila}>
                <Text style={{ flex: 1, color: color.ink2, fontSize: medidas.infoSize }} numberOfLines={1}>{s.sector ? sectores[s.sector] ?? s.sector : t("builder_no_sector")}</Text>
                <View style={[styles.riel, { backgroundColor: color.surface2 }]}>
                  <View style={{ width: `${Math.min(100, Math.max(0, s.peso))}%`, height: 6, borderRadius: 3, backgroundColor: color.accent }} />
                  <View style={{ position: "absolute", top: -3, left: `${Math.min(100, Math.max(0, s.cuota_mercado))}%`, width: 2, height: 12, backgroundColor: color.ink }} />
                </View>
                <Text style={[styles.perfilCol, { color: color.ink, fontVariant: ["tabular-nums"] }]}>{porcentajeSimple(s.peso, locale)}</Text>
              </View>
            ))}
          </Lista>
        </Bloque>
      ) : null}

      {excluidas.length > 0 ? (
        <Bloque titulo={t("builder_cartera_quitadas")}>
          <Lista>
            {excluidas.map((ticker) => (
              <Fila
                key={ticker}
                titulo={ticker}
                final={
                  <Pressable accessibilityRole="button" onPress={() => alRecuperar(ticker)} hitSlop={8}>
                    <Text style={{ color: color.accent, fontSize: 14, fontWeight: "600" }}>{t("builder_recuperar")}</Text>
                  </Pressable>
                }
              />
            ))}
          </Lista>
        </Bloque>
      ) : null}

      <Bloque titulo={t("builder_cartera_otra")}>
        <TextInput
          value={busca}
          onChangeText={(v) => { setBusca(v); setPorQue(null); }}
          autoCorrect={false}
          maxLength={60}
          placeholder={t("builder_cartera_buscar")}
          placeholderTextColor={color.muted}
          accessibilityLabel={t("builder_cartera_buscar")}
          style={[styles.buscar, { color: color.ink, backgroundColor: color.surface, borderRadius: medidas.controlRadius }]}
        />
        {consulta.trim() && lista.length > 0 ? (
          <Lista>
            {lista.slice(0, 6).map((emp) => (
              <Fila key={emp.ticker} titulo={emp.nombre ?? emp.ticker} subtitulo={emp.ticker} alPulsar={() => elegirEmpresa(emp)} />
            ))}
          </Lista>
        ) : null}
        {porQue ? (
          <View style={[styles.porque, { backgroundColor: color.surface, borderRadius: medidas.radiusCard }]}>
            <Text style={{ color: color.ink, fontSize: 15, fontWeight: "600" }}>{t("builder_why_not_selected")} · {porQue.nombre}</Text>
            <Text style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20 }}>{porQue.texto}</Text>
          </View>
        ) : null}
      </Bloque>

      <Bloque titulo={t("builder_every_first_day")}>
        <Segmento
          opciones={[
            { valor: "revisar", texto: t("builder_review_strategy") },
            { valor: "mantener", texto: t("builder_keep_strategy") },
          ] as const}
          valor={cadaDia1}
          alElegir={alCambiarCadaDia1}
        />
        <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>
          {t(cadaDia1 === "revisar" ? "builder_review_strategy_help" : "builder_keep_strategy_help")}
        </Text>
        {sinReglas ? (
          <Pressable accessibilityRole="button" onPress={irReglas} style={styles.enlace}>
            <Text style={{ color: color.accent, fontSize: medidas.infoSize, fontWeight: "600" }}>{t("builder_step_rules")}</Text>
          </Pressable>
        ) : null}
      </Bloque>
      <HojaEmpresa empresa={empresa ? previa?.elegidas.find((e) => e.ticker === empresa) : undefined} sectores={sectores} alCambiar={alExcluir} onCerrar={() => setEmpresa(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  opcion: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingVertical: 12 },
  perfilCab: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  perfilFila: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 9 },
  perfilCol: { width: 78, textAlign: "right", fontSize: 14 },
  riel: { width: 90, height: 6, borderRadius: 3, overflow: "visible", justifyContent: "center" },
  buscar: { minHeight: 44, paddingHorizontal: 14, fontSize: 17 },
  porque: { padding: 14, gap: 8 },
  enlace: { minHeight: 44, justifyContent: "center" },
});
