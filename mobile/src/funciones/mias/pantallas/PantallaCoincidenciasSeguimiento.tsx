import { useMemo, useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Vacio } from "@/compartido/ui/Vacio";
import { HojaCompararSeguimiento } from "../componentes/HojasSeguimiento";
import { useMisEstrategias } from "../consultas/estrategias";
import { useCoincidenciasCartera, useDetalleCartera } from "../consultas/seguimiento";
import {
  accionesTexto,
  dolares,
  nombresDePosiciones,
  parsearPct,
  porcentajeSinSigno,
  type CoincidenciaFilaApi,
} from "../modelo/seguimiento";

/** Coincidencias entre la cartera y su estrategia enlazada: hechos, sin recomendaciones. */
export function PantallaCoincidenciasSeguimiento({ carteraId }: { carteraId: string }) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const { color } = useTema();
  const [refrescando, setRefrescando] = useState(false);
  const [hojaComparar, setHojaComparar] = useState(false);

  const detalleQ = useDetalleCartera(carteraId);
  const coincQ = useCoincidenciasCartera(carteraId, true);
  const mias = useMisEstrategias(true);
  const detalle = detalleQ.data?.id === carteraId ? detalleQ.data : undefined;
  const datos = coincQ.data ?? null;
  const nombres = useMemo(
    () => nombresDePosiciones(detalle?.posiciones ?? []),
    [detalle],
  );
  const estrategiaId = detalle?.estrategia_id ?? datos?.estrategia_id ?? null;
  const estrategiaEnlazada = estrategiaId
    ? mias.data?.find((e) => e.id === estrategiaId) ?? null
    : null;
  const nombreEstrategia = datos?.estrategia_nombre
    ?? estrategiaEnlazada?.nombre
    ?? t("seguimiento_estrategia");
  const hora = detalle?.hora_consulta ?? "";

  const alRefrescar = async () => {
    setRefrescando(true);
    try {
      await Promise.all([detalleQ.refetch(), coincQ.refetch()]);
    } finally {
      setRefrescando(false);
    }
  };

  const refresco = (
    <RefreshControl refreshing={refrescando} onRefresh={() => void alRefrescar()} tintColor={color.accent} />
  );

  const pesoOT = (v: string | null | undefined) => {
    const n = parsearPct(v);
    return n === null ? "-" : porcentajeSinSigno(n, 1, locale);
  };
  const sumaPeso = (lista: readonly CoincidenciaFilaApi[]) =>
    lista.reduce((acc, f) => acc + (parsearPct(f.peso_cartera) ?? 0), 0);

  if (!datos && coincQ.isError) {
    return (
      <PaginaDetalle titulo={t("seguimiento_coincidencias")} refreshControl={refresco}>
        <Vacio titulo={t("seguimiento_error_cargar")} />
        <Boton texto={t("seguimiento_reintentar")} onPress={() => void alRefrescar()} />
      </PaginaDetalle>
    );
  }

  if (!datos || !detalle) {
    return (
      <PaginaDetalle titulo={t("seguimiento_coincidencias")}>
        <Esqueleto alto={34} ancho="65%" />
        <Esqueleto alto={58} ancho="50%" />
        <Esqueleto alto={52} ancho="100%" />
        <Esqueleto alto={52} ancho="100%" />
        <Esqueleto alto={52} ancho="100%" />
      </PaginaDetalle>
    );
  }

  if (!datos.estrategia_id) {
    return (
      <PaginaDetalle titulo={t("seguimiento_coincidencias")} tituloAlBajar refreshControl={refresco}>
        <View style={styles.hueco}>
          <Text style={[styles.huecoTitulo, { color: color.ink }]}>{t("seguimiento_coin_titulo_sin")}</Text>
          <Text style={[styles.huecoDesc, { color: color.muted }]}>{t("seguimiento_coin_sin_d")}</Text>
          <View style={styles.espacioBoton}>
            <Boton texto={t("seguimiento_elegir_estrategia")} onPress={() => setHojaComparar(true)} />
          </View>
        </View>
        <HojaCompararSeguimiento
          key={hojaComparar ? "comparar-abierta" : "comparar-cerrada"}
          visible={hojaComparar}
          onCerrar={() => setHojaComparar(false)}
          carteraId={carteraId}
          estrategias={mias.data ?? []}
          estrategiaActual={estrategiaId}
          onGuardada={() => setHojaComparar(false)}
        />
      </PaginaDetalle>
    );
  }

  const resumen = [
    {
      clave: "ambas",
      etiqueta: t("seguimiento_coin_en_las_dos"),
      cuenta: datos.compartidas.length,
      peso: sumaPeso(datos.compartidas) as number | null,
    },
    {
      clave: "suya",
      etiqueta: t("seguimiento_coin_solo_tuya_cab"),
      cuenta: datos.solo_tuya.length,
      peso: sumaPeso(datos.solo_tuya) as number | null,
    },
    {
      clave: "estrategia",
      etiqueta: t("seguimiento_coin_solo_estrategia_cab", { estrategia: nombreEstrategia }),
      cuenta: datos.solo_estrategia.length,
      peso: null as number | null,
    },
  ];

  const filaSimple = (f: CoincidenciaFilaApi, indice: number, conEstrategia: boolean) => (
    <Pressable
      key={f.ticker}
      accessibilityRole="button"
      accessibilityLabel={nombres[f.ticker.toUpperCase()] ?? f.nombre ?? f.ticker}
      onPress={() =>
        router.push({
          pathname: "/seguimiento/posicion",
          params: { carteraId, ticker: f.ticker },
        } as never)
      }
      style={({ pressed }) => [
        styles.filaEmpresa,
        indice > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
        pressed && styles.pulsada,
      ]}
    >
      <View style={styles.empresaTextos}>
        <Text numberOfLines={1} style={[styles.empresaNombre, { color: color.ink }]}>
          {nombres[f.ticker.toUpperCase()] ?? f.nombre ?? f.ticker}
        </Text>
        <Text numberOfLines={1} style={[styles.empresaSub, { color: color.muted }]}>
          {f.ticker}
          {f.acciones != null
            ? ` · ${t("seguimiento_acciones", { acciones: Number(f.acciones), texto: accionesTexto(f.acciones, locale) })}`
            : ""}
        </Text>
      </View>
      {conEstrategia ? (
        <Text style={[styles.pesoPar, { color: color.muted }]}>
          <Text style={{ color: color.ink, fontWeight: "700" }}>{pesoOT(f.peso_cartera)}</Text>
          {` / ${pesoOT(f.peso_estrategia)}`}
        </Text>
      ) : (
        <Text style={[styles.pesoPar, styles.pesoParFuerte, { color: color.ink }]}>{pesoOT(f.peso_cartera)}</Text>
      )}
    </Pressable>
  );

  return (
    <PaginaDetalle titulo={t("seguimiento_coincidencias")} tituloAlBajar refreshControl={refresco}>
      <View style={styles.cabecera}>
        <Text style={[styles.nombre, { color: color.ink }]}>{t("seguimiento_coincidencias")}</Text>
        <Text style={[styles.sub, { color: color.muted }]}>
          {t("seguimiento_coin_frente", { cartera: detalle.nombre, estrategia: nombreEstrategia })}
        </Text>
      </View>

      <View>
        <Text style={[styles.cabGrupo, { color: color.muted }]}>{t("seguimiento_coin_resumen_cab")}</Text>
        <View style={[styles.grupo, { backgroundColor: color.surface }]}>
          {resumen.map((r, i) => (
            <View
              key={r.clave}
              style={[
                styles.filaDato,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
              ]}
            >
              <Text style={[styles.filaEtiqueta, { color: color.ink }]}>{r.etiqueta}</Text>
              <Text style={[styles.filaValor, { color: color.ink }]}>
                {`${r.cuenta}${r.peso !== null ? ` · ${porcentajeSinSigno(r.peso, 1, locale)}` : ""}`}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {datos.compartidas.length === 0 ? (
        <View>
          <Text style={[styles.cabGrupo, { color: color.muted }]}>{t("seguimiento_coin_en_las_dos")}</Text>
          <Text style={[styles.vacioTexto, { color: color.muted }]}>{t("seguimiento_coin_ninguna")}</Text>
        </View>
      ) : (
        <View>
          <View style={styles.empCab}>
            <Text style={[styles.empCabTexto, { color: color.muted }]}>{t("seguimiento_coin_en_las_dos")}</Text>
            <Text style={[styles.empCabTexto, { color: color.muted }]}>{t("seguimiento_coin_peso_par")}</Text>
          </View>
          <View>{datos.compartidas.map((f, i) => filaSimple(f, i, true))}</View>
        </View>
      )}

      {datos.solo_tuya.length > 0 ? (
        <View>
          <View style={[styles.empCab, styles.empCabExtra]}>
            <Text style={[styles.empCabTexto, { color: color.muted }]}>{t("seguimiento_coin_solo_tuya_cab")}</Text>
            <Text style={[styles.empCabTexto, { color: color.muted }]}>{t("seguimiento_coin_peso_tuyo")}</Text>
          </View>
          <View>{datos.solo_tuya.map((f, i) => filaSimple(f, i, false))}</View>
        </View>
      ) : null}

      {datos.solo_estrategia.length > 0 ? (
        <View>
          <View style={[styles.empCab, styles.empCabExtra]}>
            <Text style={[styles.empCabTexto, { color: color.muted }]}>
              {t("seguimiento_coin_solo_estrategia_cab", { estrategia: nombreEstrategia })}
            </Text>
            <Text style={[styles.empCabTexto, { color: color.muted }]}>{t("seguimiento_coin_peso_estrategia")}</Text>
          </View>
          <View>
            {datos.solo_estrategia.map((f, i) => (
              <View
                key={f.ticker}
                style={[
                  styles.filaEmpresa,
                  i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                ]}
              >
                <View style={styles.empresaTextos}>
                  <Text numberOfLines={1} style={[styles.empresaNombre, { color: color.ink }]}>
                    {nombres[f.ticker.toUpperCase()] ?? f.nombre ?? f.ticker}
                  </Text>
                  <Text numberOfLines={1} style={[styles.empresaSub, { color: color.muted }]}>
                    {f.ticker}
                    {f.precio != null ? ` · ${dolares(Number(f.precio), locale)}` : ""}
                  </Text>
                </View>
                <Text style={[styles.pesoPar, { color: color.muted }]}>{pesoOT(f.peso_estrategia)}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <Text style={[styles.pie, { color: color.muted }]}>
        {`${hora ? `${t("seguimiento_pie_vivo_hora", { hora })} ` : ""}${t("seguimiento_coin_pie")}`}
      </Text>
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  cabecera: { paddingTop: 6, gap: 1 },
  nombre: { fontSize: 24, lineHeight: 30, fontWeight: "700", letterSpacing: -0.4 },
  sub: { fontSize: 15, lineHeight: 20, marginTop: 1 },
  cabGrupo: { fontSize: 13, lineHeight: 18, marginTop: 26, marginBottom: 6 },
  grupo: { borderRadius: 14 },
  filaDato: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 8 },
  filaEtiqueta: { flex: 1, fontSize: 16, lineHeight: 21 },
  filaValor: { fontSize: 16, lineHeight: 21, fontWeight: "700", fontVariant: ["tabular-nums"] },
  empCab: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginTop: 20, marginBottom: 2 },
  empCabExtra: { marginTop: 26 },
  empCabTexto: { fontSize: 13, lineHeight: 18 },
  filaEmpresa: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  empresaTextos: { flex: 1, minWidth: 0 },
  empresaNombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  empresaSub: { fontSize: 15, lineHeight: 20, marginTop: 1 },
  pesoPar: { fontSize: 15, lineHeight: 20, fontVariant: ["tabular-nums"] },
  pesoParFuerte: { fontWeight: "700" },
  pulsada: { opacity: 0.6 },
  vacioTexto: { fontSize: 15, lineHeight: 20, paddingVertical: 10 },
  hueco: { paddingTop: 40, paddingBottom: 20 },
  huecoTitulo: { fontSize: 26, lineHeight: 32, fontWeight: "700", letterSpacing: -0.5 },
  huecoDesc: { fontSize: 15, lineHeight: 20, marginTop: 6 },
  espacioBoton: { marginTop: 22, maxWidth: 340 },
  pie: { fontSize: 13, lineHeight: 18, textAlign: "center", marginTop: 22, marginHorizontal: 4 },
});
