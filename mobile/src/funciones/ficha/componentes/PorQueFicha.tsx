import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "use-intl";
import Svg, { Circle, Path } from "react-native-svg";
import { subPuesto, vistaPorQue, type Frase } from "@vennett/liga-dominio";
import { ErrorApi, errorDeApi, useApi } from "@/compartido/api/Api";
import { useBuscarUniverso, type EmpresaBusqueda } from "@/compartido/consultas/universo";
import { useTema } from "@/compartido/tema/useTema";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { Pildora } from "@/compartido/ui/Pildora";

type Props = {
  id: string;
  locale: "es" | "en";
  /** Peso actual de cada empresa de la cartera. */
  pesos: Map<string, number>;
  nombres: Map<string, string>;
};

/** «¿Por qué no está…?»: el dueño busca una empresa y ve regla a regla por qué no entra. */
export function PorQueFicha({ id, locale, pesos, nombres }: Props) {
  const t = useTranslations();
  const api = useApi();
  const { color } = useTema();
  const [texto, setTexto] = useState("");
  const [consulta, setConsulta] = useState("");
  const [ticker, setTicker] = useState<string | null>(null);
  const [abiertas, setAbiertas] = useState(false);
  const [foco, setFoco] = useState(false);

  useEffect(() => {
    const espera = setTimeout(() => setConsulta(texto.trim()), 200);
    return () => clearTimeout(espera);
  }, [texto]);

  const resultados = useBuscarUniverso(ticker ? "" : consulta);
  const porQue = useQuery({
    queryKey: ["liga", "porque", id, ticker, locale],
    enabled: ticker !== null,
    queryFn: async () => {
      const { data, error, response } = await api.GET("/liga/estrategias/{id}/por-que/{ticker}", {
        params: { path: { id, ticker: ticker! } },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    meta: { persistir: false },
  });

  const escribir = (valor: string) => {
    setTexto(valor);
    setTicker(null);
    setAbiertas(false);
  };
  const elegir = (e: EmpresaBusqueda) => {
    setTexto(e.corto ?? e.nombre ?? e.ticker);
    setTicker(e.ticker);
  };

  const etiquetaLocale = locale === "en" ? "en-US" : "es-ES";
  const uno = new Intl.NumberFormat(etiquetaLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const peso = (v: number) => `${uno.format(v)}\u00A0%`;
  const frase = (f: Frase) => ("clave" in f ? t(f.clave, f.valores) : f.texto);
  const sep = { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line };

  const aviso = (mensaje: string) => (
    <Text accessibilityRole="alert" style={[styles.vacio, { color: color.muted }]}>{mensaje}</Text>
  );
  const esqueleto = (
    <View style={styles.esqueleto}>
      <Esqueleto alto={17} ancho="48%" />
      <Esqueleto alto={13} ancho="28%" />
    </View>
  );

  const fila = (nombre: string, sub: string, pildora: string, fuera: boolean) => (
    <View style={styles.fila}>
      <View style={styles.ladoIzq}>
        <Text numberOfLines={1} style={[styles.nombre, { color: color.ink }]}>{nombre}</Text>
        <Text numberOfLines={1} style={[styles.sub, { color: color.muted }]}>{sub}</Text>
      </View>
      {fuera ? (
        <View style={[styles.fuera, { borderColor: color.line }]}>
          <Text style={[styles.fueraTexto, { color: color.muted }]}>{pildora}</Text>
        </View>
      ) : (
        <Pildora texto={pildora} solida />
      )}
    </View>
  );

  const explicacion = () => {
    const d = porQue.data!;
    const mio = pesos.get(d.ticker) ?? null;
    const vista = vistaPorQue(d, mio, locale, pesos.size > 0);
    const pildora = vista.pildora === "fuera" ? t("app_porque_fuera")
      : "peso" in vista.pildora ? peso(vista.pildora.peso)
        : locale === "en" ? `#${vista.pildora.puesto}` : `${vista.pildora.puesto}.ª`;
    const u = mio == null && d.estado === "corte" ? d.ultima : null;
    const cumplidas = d.reglas.filter((r) => r.cumple).length;
    const fecha = new Intl.DateTimeFormat(etiquetaLocale, { day: "numeric", month: "short", timeZone: "UTC" })
      .format(new Date(d.dia)).replace(".", "");
    return (
      <View>
        {u && (
          <>
            <View style={styles.ultima}>
              {fila(nombres.get(u.ticker) ?? u.nombre, frase(subPuesto(u.puesto, u.nota, locale)), peso(Number(u.peso)), false)}
            </View>
            <View style={styles.corte}>
              <View style={[styles.raya, { borderColor: color.accent }]} />
              <Text style={[styles.corteTexto, { color: color.accent }]}>{t("app_porque_corte")}</Text>
              <View style={[styles.raya, { borderColor: color.accent }]} />
            </View>
          </>
        )}
        {fila(d.nombre, frase(vista.sub), pildora, vista.pildora === "fuera")}
        {d.reglas.length > 0 && (
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={t("app_porque_barra", { ok: cumplidas, total: d.reglas.length })}
            style={styles.barra}
          >
            {d.reglas.map((r, i) => (
              <View key={i} style={[styles.tramo, { backgroundColor: r.cumple ? color.accent : color.bad }]} />
            ))}
          </View>
        )}
        <View style={styles.linea}>
          <Text style={[styles.lineaTexto, { color: color.ink }]}>{frase(vista.linea)}</Text>
          {d.reglas.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: abiertas }}
              onPress={() => setAbiertas(!abiertas)}
              hitSlop={12}
            >
              <Text style={[styles.enlace, { color: color.accent }]}>
                {t(abiertas ? "app_porque_ocultar" : "app_porque_ver")}
              </Text>
            </Pressable>
          )}
        </View>
        {abiertas && d.reglas.map((r, i) => (
          <View key={i} style={[styles.regla, sep]}>
            <Text style={[styles.reglaDetalle, { color: color.ink }]}>{r.detalle}</Text>
            <Text style={[styles.reglaEstado, { color: r.cumple ? color.muted : color.bad }]}>
              {r.cumple ? t("app_porque_si") : r.motivo}
            </Text>
          </View>
        ))}
        <Text style={[styles.fecha, { color: color.muted }]}>{t("app_porque_fecha", { fecha })}</Text>
      </View>
    );
  };

  const fallo = (e: Error) => aviso(e instanceof ErrorApi ? t("app_error_generico") : e.message);
  let cuerpo = null;
  if (ticker) {
    cuerpo = porQue.data ? explicacion() : porQue.isError ? fallo(porQue.error) : esqueleto;
  } else if (texto.trim()) {
    const lista = (resultados.data ?? []).slice(0, 4);
    cuerpo = resultados.isError ? fallo(resultados.error)
      : resultados.isPending || consulta !== texto.trim() ? esqueleto
        : lista.length === 0 ? aviso(t("app_porque_sin_resultados"))
          : lista.map((e, i) => (
            <Pressable
              key={e.ticker}
              accessibilityRole="button"
              onPress={() => elegir(e)}
              style={({ pressed }) => [styles.opcion, i > 0 && sep, pressed && { opacity: 0.7 }]}
            >
              <Text numberOfLines={1} style={[styles.nombre, { color: color.ink }]}>{e.corto ?? e.nombre ?? e.ticker}</Text>
              <Text style={[styles.sub, { color: color.muted }]}>{e.ticker}</Text>
            </Pressable>
          ));
  }

  return (
    <View style={styles.raiz}>
      <View style={[styles.campo, { backgroundColor: color.surface2, borderColor: foco ? color.accent : "transparent" }]}>
        <Svg width={17} height={17} viewBox="0 0 20 20" fill="none" stroke={color.muted} strokeWidth={1.8} strokeLinecap="round">
          <Circle cx={8.5} cy={8.5} r={5.5} />
          <Path d="m13 13 4 4" />
        </Svg>
        <TextInput
          value={texto}
          onChangeText={escribir}
          onFocus={() => setFoco(true)}
          onBlur={() => setFoco(false)}
          autoCorrect={false}
          maxLength={60}
          returnKeyType="search"
          placeholder={t("app_porque_buscar")}
          placeholderTextColor={color.muted}
          accessibilityLabel={t("app_porque_buscar")}
          style={[styles.entrada, { color: color.ink }]}
        />
        {texto ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("app_porque_borrar")} onPress={() => escribir("")} hitSlop={12}>
            <Text style={[styles.borrar, { color: color.muted }]}>×</Text>
          </Pressable>
        ) : null}
      </View>
      {cuerpo ? <View accessibilityLiveRegion="polite">{cuerpo}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { gap: 6 },
  campo: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 50, borderRadius: 14, paddingHorizontal: 14, borderWidth: 1.5 },
  entrada: { flex: 1, fontSize: 17, paddingVertical: 0 },
  borrar: { fontSize: 22, lineHeight: 24 },
  esqueleto: { gap: 7, paddingVertical: 14 },
  vacio: { fontSize: 15, lineHeight: 20, marginTop: 8 },
  opcion: { minHeight: 58, justifyContent: "center", paddingVertical: 8, gap: 1 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  ladoIzq: { flex: 1, minWidth: 0, gap: 1 },
  nombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  sub: { fontSize: 15, lineHeight: 20 },
  fuera: { minWidth: 70, height: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  fueraTexto: { fontSize: 16, fontWeight: "600" },
  ultima: { opacity: 0.55 },
  corte: { flexDirection: "row", alignItems: "center", gap: 8 },
  raya: { flex: 1, borderTopWidth: 1.5, borderStyle: "dashed" },
  corteTexto: { fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase" },
  barra: { flexDirection: "row", gap: 4, paddingVertical: 10 },
  tramo: { flex: 1, height: 5, borderRadius: 3 },
  linea: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  lineaTexto: { flex: 1, fontSize: 15, lineHeight: 20 },
  enlace: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  regla: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 10 },
  reglaDetalle: { flex: 1, fontSize: 15, lineHeight: 20 },
  reglaEstado: { maxWidth: "55%", textAlign: "right", fontSize: 15, lineHeight: 20, fontWeight: "600" },
  fecha: { fontSize: 12, textAlign: "right", marginTop: 6 },
});
