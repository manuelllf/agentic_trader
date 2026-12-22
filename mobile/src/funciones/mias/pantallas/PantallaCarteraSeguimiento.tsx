import { useMemo, useState } from "react";
import { Alert, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { signo } from "@vennett/liga-dominio";
import { ErrorApi } from "@/compartido/api/Api";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { MenuPuntos } from "@/compartido/ui/MenuPuntos";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Pildora } from "@/compartido/ui/Pildora";
import { Segmento } from "@/compartido/ui/Segmento";
import { Vacio } from "@/compartido/ui/Vacio";
import { Baldosa } from "../componentes/ListaSeguimiento";
import { CurvaSeguimiento } from "../componentes/CurvaSeguimiento";
import {
  HojaCarteraSeguimiento,
  HojaCompararSeguimiento,
  HojaImportarSeguimiento,
  HojaMovimientoSeguimiento,
  HojaPeriodoSeguimiento,
} from "../componentes/HojasSeguimiento";
import { useMisEstrategias } from "../consultas/estrategias";
import {
  useBorrarCartera,
  useCoincidenciasCartera,
  useDetalleCartera,
  useResumenSeguimiento,
  useSerieCartera,
} from "../consultas/seguimiento";
import {
  accionesTexto,
  diferenciaSerie,
  dolares,
  dolaresConSigno,
  estadoCoincidencias,
  fechaCorta,
  nombresDePosiciones,
  nombresDePrecios,
  parsearPct,
  pctPosicion,
  porcentajeSeguimiento,
  porcentajeSinSigno,
  puntoFinalSerie,
  sinSerieEstrategia,
  tonoPct,
  totalesRealizadoDividendos,
  ultimaVenta,
  type ModoPosicion,
  type PeriodoSerie,
} from "../modelo/seguimiento";

/** Detalle de cartera de Seguimiento: resumen, curva explorable, Comparar y posiciones. */
export function PantallaCarteraSeguimiento({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const { color } = useTema();
  const aviso = useToast();
  const borrarCartera = useBorrarCartera();
  const [periodo, setPeriodo] = useState<PeriodoSerie>("total");
  const [modo, setModo] = useState<ModoPosicion>("diario");
  const [refrescando, setRefrescando] = useState(false);
  const [hojaEditar, setHojaEditar] = useState(false);
  const [hojaComparar, setHojaComparar] = useState(false);
  const [hojaMovimiento, setHojaMovimiento] = useState(false);
  const [hojaPeriodo, setHojaPeriodo] = useState(false);
  const [hojaImportar, setHojaImportar] = useState(false);

  const resumen = useResumenSeguimiento(true);
  const detalleQ = useDetalleCartera(id);
  const serieQ = useSerieCartera(id, periodo);
  const mias = useMisEstrategias(true);
  // El detalle anterior solo vale si es de esta cartera: al cambiar de cartera no se mezcla.
  const detalle = detalleQ.data?.id === id ? detalleQ.data : undefined;
  const carteraResumen = resumen.data?.carteras.find((c) => c.id === id);
  // Nombres del resumen y del detalle: sin búsqueda por empresa.
  const nombres = useMemo(
    () => ({
      ...nombresDePrecios(carteraResumen?.posiciones),
      ...nombresDePosiciones(detalle?.posiciones ?? []),
    }),
    [carteraResumen, detalle],
  );
  const estrategiaId = detalle?.estrategia_id ?? carteraResumen?.estrategia_id ?? null;
  const estrategiaEnlazada = estrategiaId
    ? mias.data?.find((e) => e.id === estrategiaId) ?? null
    : null;
  const etiquetaEstrategia = estrategiaEnlazada?.nombre
    ?? (estrategiaId ? t("seguimiento_estrategia") : null);
  const coincQ = useCoincidenciasCartera(id, Boolean(estrategiaId));
  const coincDatos = coincQ.data?.estrategia_id ? coincQ.data : null;
  const coinResumen = coincDatos ? {
    compartidas: coincDatos.compartidas.length,
    soloTuya: coincDatos.solo_tuya.length,
    soloEstrategia: coincDatos.solo_estrategia.length,
    totalEstrategia: coincDatos.compartidas.length + coincDatos.solo_estrategia.length,
  } : null;
  const estadoCoin = estadoCoincidencias(estrategiaId, Boolean(coinResumen), coincQ.isError);
  const textoCoinCuentas = coinResumen
    ? `${t("seguimiento_coin_compartidas", { count: coinResumen.compartidas })} · ${t("seguimiento_coin_solo_tuyas", { count: coinResumen.soloTuya })} · ${t("seguimiento_coin_solo_estrategia_corto", { count: coinResumen.soloEstrategia })}`
    : null;
  const subCoin = estadoCoin === "listo" && textoCoinCuentas
    ? textoCoinCuentas
    : estadoCoin === "cargando"
      ? t("seguimiento_cargando")
      : estadoCoin === "error"
        ? t("seguimiento_error_cargar")
        : t("seguimiento_coin_sin_estrategia_sub");

  // En Total la serie ya viene en el detalle: la petición propia solo va en Semana o en el mes.
  const serie = periodo === "total" ? detalle?.serie : serieQ.data;
  const fin = puntoFinalSerie(serie);
  const sinSerie = sinSerieEstrategia(serie, Boolean(estrategiaId));
  const nombreRef = !sinSerie && estrategiaEnlazada?.nombre
    ? estrategiaEnlazada.nombre
    : t("seguimiento_sp500");
  const dif = serie
    ? diferenciaSerie(serie, Boolean(estrategiaId))
    : periodo === "total"
      ? parsearPct(carteraResumen?.dif)
      : null;
  const hora = detalle?.hora_consulta ?? resumen.data?.hora_consulta ?? "";
  const posiciones = detalle?.posiciones ?? [];
  const abiertas = posiciones
    .filter((p) => !p.cerrada)
    .slice()
    .sort((a, b) => Number(b.valor ?? 0) - Number(a.valor ?? 0));
  const cerradas = posiciones.filter((p) => p.cerrada);
  const { realizado: realizadoTotal, dividendos: dividendosTotal } = totalesRealizadoDividendos(posiciones);
  const primerIndiceE = serie?.e ? serie.e.findIndex((v) => parsearPct(v) !== null) : -1;
  const pieCurva = serie && serie.d?.length
    ? (primerIndiceE > 0 && serie.d[primerIndiceE]
      ? t("seguimiento_curva_bloque_pie_tarde", {
        fecha: fechaCorta(serie.d[0]!, locale),
        estrategia: estrategiaEnlazada?.nombre ?? t("seguimiento_estrategia"),
        fechaEstrategia: fechaCorta(serie.d[primerIndiceE]!, locale),
      })
      : t("seguimiento_curva_bloque_pie", { fecha: fechaCorta(serie.d[0]!, locale) }))
    : null;
  const textoPeriodoBtn = periodo === "semana"
    ? t("seguimiento_semana")
    : periodo === "mes"
      ? t("seguimiento_periodo_btn_mes")
      : t("seguimiento_periodo_btn_inicio");
  const vacia = Boolean(detalle && posiciones.length === 0);
  const valor = detalle ? Number(detalle.valor) : Number(carteraResumen?.valor ?? 0);
  const sub = vacia
    ? t("seguimiento_cartera_sub_nueva")
    : t("seguimiento_cartera_sub", { valor: dolares(valor, locale) });

  const confirmarEliminarCartera = () => {
    Alert.alert(t("seguimiento_borrar_t", { nombre: detalle?.nombre ?? "" }), t("seguimiento_borrar_d"), [
      { text: t("app_mias_menu_cancelar"), style: "cancel" },
      {
        text: t("seguimiento_eliminar_cartera"),
        style: "destructive",
        onPress: () => {
          void borrarCartera
            .mutateAsync(id)
            .then(() => {
              aviso.mostrar({ texto: t("seguimiento_cartera_eliminada") });
              setHojaEditar(false);
              router.back();
            })
            .catch((e: unknown) => {
              const texto = e instanceof ErrorApi ? t("seguimiento_error_generico") : e instanceof Error && e.message ? e.message : t("seguimiento_error_generico");
              aviso.mostrar({ texto });
            });
        },
      },
    ]);
  };

  const alRefrescar = async () => {
    setRefrescando(true);
    try {
      await Promise.all([
        detalleQ.refetch(),
        resumen.refetch(),
        ...(periodo !== "total" ? [serieQ.refetch()] : []),
        ...(estrategiaId ? [coincQ.refetch()] : []),
      ]);
    } finally {
      setRefrescando(false);
    }
  };

  const refresco = (
    <RefreshControl refreshing={refrescando} onRefresh={() => void alRefrescar()} tintColor={color.accent} />
  );

  if (!detalle && detalleQ.isError) {
    return (
      <PaginaDetalle titulo="" refreshControl={refresco}>
        <Vacio titulo={t("seguimiento_error_cargar")} />
        <Boton texto={t("seguimiento_reintentar")} onPress={() => void detalleQ.refetch()} />
      </PaginaDetalle>
    );
  }

  if (!detalle) {
    return (
      <PaginaDetalle titulo="">
        <Esqueleto alto={54} ancho="70%" />
        <Esqueleto alto={58} ancho="55%" />
        <Esqueleto alto={170} ancho="100%" />
        <Esqueleto alto={52} ancho="100%" />
        <Esqueleto alto={62} ancho="100%" />
      </PaginaDetalle>
    );
  }

  return (
    <PaginaDetalle titulo={detalle.nombre} tituloAlBajar refreshControl={refresco}>
      <View style={styles.cabecera}>
        <Baldosa tipo="cartera" tamano={54} />
        <View style={styles.cabeceraTextos}>
          <Text numberOfLines={1} style={[styles.nombre, { color: color.ink }]}>{detalle.nombre}</Text>
          <Text numberOfLines={1} style={[styles.sub, { color: color.muted }]}>{sub}</Text>
        </View>
        <MenuPuntos
          etiqueta={t("seguimiento_opciones")}
          acciones={[
            { texto: t("seguimiento_editar_cartera"), sf: "pencil", onPress: () => setHojaEditar(true) },
            { texto: t("seguimiento_eliminar_cartera"), destructiva: true, sf: "trash", onPress: confirmarEliminarCartera },
          ]}
        />
      </View>

      {vacia ? (
        <>
          <View style={styles.hueco}>
            <Text style={[styles.huecoTitulo, { color: color.ink }]}>{t("seguimiento_primera_operacion_t")}</Text>
            <Text style={[styles.huecoDesc, { color: color.muted }]}>{t("seguimiento_primera_operacion_d")}</Text>
            <View style={styles.vacioAcciones}>
              <Boton texto={t("seguimiento_registrar_operacion")} onPress={() => setHojaMovimiento(true)} />
              <Boton texto={t("seguimiento_importar_fichero")} neutro onPress={() => setHojaImportar(true)} />
            </View>
          </View>
        </>
      ) : (
        <>
          <View style={styles.cf}>
            {dif !== null ? (
              <>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                  style={[styles.cifra, { color: color.ink }]}
                >
                  {signo(dif, 1, locale)}
                </Text>
                <Text style={[styles.cfTexto, { color: color.ink2 }]}>
                  {t(dif < 0 ? "seguimiento_puntos_bajo" : "seguimiento_puntos_sobre", { ref: nombreRef })}
                </Text>
              </>
            ) : (
              <View style={styles.flex1} />
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("seguimiento_cambiar_periodo_aria")}
              onPress={() => setHojaPeriodo(true)}
              style={({ pressed }) => [
                styles.periodoGrupo,
                { backgroundColor: color.surface2 },
                pressed && styles.pulsada,
              ]}
            >
              <Text style={[styles.periodoTexto, { color: color.ink }]}>{textoPeriodoBtn}</Text>
              <Svg width={14} height={14} viewBox="0 0 24 24">
                <Path d="m7 15 5 5 5-5M7 9l5-5 5 5" fill="none" stroke={color.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            </Pressable>
          </View>

          {sinSerie ? (
            <Text style={[styles.pie, { color: color.muted }]}>{t("seguimiento_estrategia_sin_sesiones")}</Text>
          ) : null}
          {(serie?.excluidas?.length ?? 0) > 0 ? (
            <Text style={[styles.pie, { color: color.muted }]}>
              {t("seguimiento_sin_cotizaciones_curva", { tickers: serie!.excluidas!.join(", ") })}
            </Text>
          ) : null}

          {serie ? (
            <CurvaSeguimiento serie={serie} etiquetaEstrategia={etiquetaEstrategia} />
          ) : serieQ.isError ? (
            <View style={[styles.curvaCaja, styles.vacia]}>
              <Text style={[styles.curvaTexto, { color: color.muted }]}>{t("seguimiento_error_cargar")}</Text>
              <View style={styles.espacioBoton}>
                <Boton texto={t("seguimiento_reintentar")} onPress={() => void serieQ.refetch()} />
              </View>
            </View>
          ) : (
            <View style={styles.curvaCaja}>
              <Esqueleto alto={170} ancho="100%" radio={12} />
            </View>
          )}

          <View style={[styles.grupo, { backgroundColor: color.surface }]}>
            <View style={styles.filaGrupo}>
              <View style={[styles.sw, { backgroundColor: color.ink }]} />
              <Text style={[styles.filaGrupoTexto, { color: color.ink }]}>{t("seguimiento_tu_cartera")}</Text>
              <Text style={[styles.filaGrupoValor, { color: color.ink }]}>
                {fin.c !== null ? porcentajeSeguimiento(fin.c, 1, locale) : "-"}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("seguimiento_comparar_con")}
              onPress={() => setHojaComparar(true)}
              style={({ pressed }) => [
                styles.filaGrupo,
                styles.filaGrupoSep,
                { borderTopColor: color.line },
                pressed && styles.pulsada,
              ]}
            >
              <View style={[styles.sw, { backgroundColor: color.accent }]} />
              <Text numberOfLines={1} style={[styles.filaGrupoTexto, { color: color.ink }]}>
                {estrategiaEnlazada?.nombre ?? t("seguimiento_elegir_estrategia")}
              </Text>
              <Text style={[styles.filaGrupoValor, { color: color.ink }]}>
                {estrategiaId && fin.e !== null ? porcentajeSeguimiento(fin.e, 1, locale) : ""}
              </Text>
              <Text style={[styles.chev, { color: color.muted }]}>›</Text>
            </Pressable>
            <View style={[styles.filaGrupo, styles.filaGrupoSep, { borderTopColor: color.line }]}>
              <View style={[styles.swSp, { borderTopColor: color.muted }]} />
              <Text style={[styles.filaGrupoTexto, { color: color.ink }]}>{t("seguimiento_sp500")}</Text>
              <Text style={[styles.filaGrupoValor, { color: color.ink }]}>
                {fin.s !== null ? porcentajeSeguimiento(fin.s, 1, locale) : "-"}
              </Text>
            </View>
          </View>

          {pieCurva ? (
            <Text style={[styles.pie, styles.pieCurva, { color: color.muted }]}>{pieCurva}</Text>
          ) : null}

          <View style={[styles.coincCaja, { backgroundColor: color.surface }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t("seguimiento_coincidencias")}. ${subCoin}`}
              onPress={() => {
                if (estadoCoin === "error") {
                  void coincQ.refetch();
                } else if (estrategiaId) {
                  router.push({
                    pathname: "/seguimiento/coincidencias",
                    params: { carteraId: id },
                  } as never);
                } else {
                  setHojaComparar(true);
                }
              }}
              style={({ pressed }) => [styles.filaCoinc, pressed && styles.pulsada]}
            >
              <View style={styles.filaTextos}>
                <Text style={[styles.coincTitulo, { color: color.ink }]}>{t("seguimiento_coincidencias")}</Text>
                <Text numberOfLines={2} style={[styles.coincSub, { color: color.muted }]}>
                  {subCoin}
                </Text>
              </View>
              {estadoCoin === "listo" && coinResumen ? (
                <Text style={[styles.coincValor, { color: color.ink }]}>
                  {`${coinResumen.compartidas}/${coinResumen.totalEstrategia}`}
                </Text>
              ) : null}
              <Text style={[styles.chev, { color: color.muted }]}>›</Text>
            </Pressable>
          </View>

          <View style={styles.segmentoFila}>
            <Segmento
              compacto
              estilo={{ minHeight: 50 }}
              valor={modo}
              alElegir={setModo}
              opciones={[
                { valor: "diario", texto: t("seguimiento_diario") },
                { valor: "total", texto: t("seguimiento_acumulado") },
              ]}
            />
          </View>

          <View style={styles.empCab}>
            <Text style={[styles.empCabTexto, { color: color.muted }]}>{t("seguimiento_posiciones")}</Text>
            <Text style={[styles.empCabTexto, { color: color.muted }]}>
              {t(modo === "diario" ? "seguimiento_hoy" : "seguimiento_resultado")}
            </Text>
          </View>

          <View>
            {abiertas.map((p, i) => {
              const pct = pctPosicion(p, modo);
              const pesoPct = parsearPct(p.peso);
              const subFila = `${t("seguimiento_acciones_valor", {
                acciones: Number(p.acciones), texto: accionesTexto(p.acciones, locale),
                valor: p.valor != null ? dolares(Number(p.valor), locale) : "-",
              })}${pesoPct !== null ? ` · ${t("seguimiento_peso", { peso: porcentajeSinSigno(pesoPct, 1, locale) })}` : ""}`;
              return (
                <Pressable
                  key={p.ticker}
                  accessibilityRole="button"
                  accessibilityLabel={nombres[p.ticker.toUpperCase()] ?? p.ticker}
                  onPress={() =>
                    router.push({
                      pathname: "/seguimiento/posicion",
                      params: { carteraId: id, ticker: p.ticker },
                    } as never)
                  }
                  style={({ pressed }) => [
                    styles.filaPosicion,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                    pressed && styles.pulsada,
                  ]}
                >
                  <View style={styles.filaTextos}>
                    <Text numberOfLines={1} style={[styles.posicionNombre, { color: color.ink }]}>
                      {nombres[p.ticker.toUpperCase()] ?? p.ticker}
                    </Text>
                    <Text numberOfLines={1} style={[styles.posicionSub, { color: color.muted }]}>
                      {subFila}
                    </Text>
                  </View>
                  <Pildora
                    solida
                    tono={tonoPct(pct)}
                    texto={pct === null ? "-" : porcentajeSeguimiento(pct, 1, locale)}
                  />
                </Pressable>
              );
            })}
          </View>

          {(realizadoTotal !== 0 || dividendosTotal > 0) ? (
            <>
              <Text style={[styles.cabVentas, { color: color.muted }]}>{t("seguimiento_ventas_dividendos_cab")}</Text>
              <View style={[styles.grupo, { backgroundColor: color.surface, marginTop: 0 }]}>
                {realizadoTotal !== 0 ? (
                  <View style={styles.filaDato}>
                    <Text style={[styles.filaGrupoTexto, { color: color.ink }]}>{t("seguimiento_resultado_realizado")}</Text>
                    <Text style={[styles.filaGrupoValor, { color: color.ink }]}>
                      {dolaresConSigno(realizadoTotal, locale)}
                    </Text>
                  </View>
                ) : null}
                {dividendosTotal > 0 ? (
                  <View
                    style={[
                      styles.filaDato,
                      realizadoTotal !== 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                    ]}
                  >
                    <Text style={[styles.filaGrupoTexto, { color: color.ink }]}>{t("seguimiento_dividendos_cobrados")}</Text>
                    <Text style={[styles.filaGrupoValor, { color: color.ink }]}>
                      {dolaresConSigno(dividendosTotal, locale)}
                    </Text>
                  </View>
                ) : null}
              </View>
            </>
          ) : null}

          {cerradas.length > 0 ? (
            <>
              <View style={[styles.empCab, styles.cerradasCab]}>
                <Text style={[styles.empCabTexto, { color: color.muted }]}>{t("seguimiento_posiciones_cerradas")}</Text>
                <Text style={[styles.empCabTexto, { color: color.muted }]}>{t("seguimiento_realizado_cab")}</Text>
              </View>
              <View>
                {cerradas.map((p, i) => {
                  const ultVenta = ultimaVenta(p);
                  const cerradoPct = parsearPct(p.total_pct);
                  const subFila = `${ultVenta
                    ? t("seguimiento_cerrada_el", { fecha: fechaCorta(ultVenta.fecha, locale) })
                    : t("seguimiento_posicion_estado_cerrada")} · ${dolaresConSigno(Number(p.realizado) || 0, locale)}`;
                  return (
                    <Pressable
                      key={p.ticker}
                      accessibilityRole="button"
                      accessibilityLabel={nombres[p.ticker.toUpperCase()] ?? p.ticker}
                      onPress={() =>
                        router.push({
                          pathname: "/seguimiento/posicion",
                          params: { carteraId: id, ticker: p.ticker },
                        } as never)
                      }
                      style={({ pressed }) => [
                        styles.filaPosicion,
                        i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                        pressed && styles.pulsada,
                      ]}
                    >
                      <View style={styles.filaTextos}>
                        <Text numberOfLines={1} style={[styles.posicionNombre, { color: color.ink }]}>
                          {nombres[p.ticker.toUpperCase()] ?? p.ticker}
                        </Text>
                        <Text numberOfLines={1} style={[styles.posicionSub, { color: color.muted }]}>
                          {subFila}
                        </Text>
                      </View>
                      <Pildora
                        solida
                        tono="neutro"
                        texto={cerradoPct !== null
                          ? porcentajeSeguimiento(cerradoPct, 1, locale)
                          : t("seguimiento_acciones", { acciones: 0, texto: accionesTexto(0, locale) })}
                      />
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          <View style={styles.espacioBoton}>
            <Boton texto={t("seguimiento_registrar_operacion")} onPress={() => setHojaMovimiento(true)} />
          </View>

          {hora ? (
            <Text style={[styles.pie, { color: color.muted }]}>
              {t("seguimiento_pie_vivo_hora", { hora })}
            </Text>
          ) : null}
        </>
      )}

      <HojaCarteraSeguimiento
        key={hojaEditar ? `editar-abierta-${detalle.id}` : "editar-cerrada"}
        visible={hojaEditar}
        onCerrar={() => setHojaEditar(false)}
        estrategias={mias.data ?? []}
        cartera={{ id: detalle.id, nombre: detalle.nombre, estrategia_id: estrategiaId }}
        onGuardada={() => setHojaEditar(false)}
        onEliminar={confirmarEliminarCartera}
      />
      <HojaCompararSeguimiento
        key={hojaComparar ? "comparar-abierta" : "comparar-cerrada"}
        visible={hojaComparar}
        onCerrar={() => setHojaComparar(false)}
        carteraId={id}
        estrategias={mias.data ?? []}
        estrategiaActual={estrategiaId}
        onGuardada={() => setHojaComparar(false)}
      />
      <HojaMovimientoSeguimiento
        key={hojaMovimiento ? "movimiento-abierta" : "movimiento-cerrada"}
        visible={hojaMovimiento}
        onCerrar={() => setHojaMovimiento(false)}
        carteraId={id}
        posiciones={detalle.posiciones}
      />
      <HojaPeriodoSeguimiento
        key={hojaPeriodo ? "periodo-abierta" : "periodo-cerrada"}
        visible={hojaPeriodo}
        onCerrar={() => setHojaPeriodo(false)}
        periodo={periodo}
        fechaInicio={detalle.serie.d?.[0] ?? null}
        onElegir={setPeriodo}
      />
      <HojaImportarSeguimiento
        key={hojaImportar ? "importar-abierta" : "importar-cerrada"}
        visible={hojaImportar}
        onCerrar={() => setHojaImportar(false)}
        carteras={resumen.data?.carteras ?? []}
        onVerCartera={(nuevaId) => {
          setHojaImportar(false);
          if (nuevaId !== id) {
            router.push({ pathname: "/seguimiento/cartera/[id]", params: { id: nuevaId } } as never);
          }
        }}
      />
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  cabecera: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 6 },
  cabeceraTextos: { flex: 1, minWidth: 0 },
  nombre: { fontSize: 24, lineHeight: 30, fontWeight: "700", letterSpacing: -0.4 },
  sub: { fontSize: 15, lineHeight: 20, marginTop: 1 },
  hueco: { paddingTop: 40, paddingBottom: 20 },
  huecoTitulo: { fontSize: 26, lineHeight: 32, fontWeight: "700", letterSpacing: -0.5 },
  huecoDesc: { fontSize: 15, lineHeight: 20, marginTop: 6 },
  vacioAcciones: { marginTop: 22, gap: 10, maxWidth: 340 },
  cf: { flexDirection: "row", alignItems: "flex-end", gap: 12, marginTop: 20 },
  flex1: { flex: 1 },
  cifra: {
    fontSize: 56,
    lineHeight: 56,
    fontWeight: "700",
    letterSpacing: -2,
    fontVariant: ["tabular-nums"],
  },
  cfTexto: { flex: 1, fontSize: 15, lineHeight: 19, paddingBottom: 4 },
  periodoGrupo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    marginBottom: 4,
    flexShrink: 0,
  },
  periodoTexto: { fontSize: 15, fontWeight: "600" },
  pieCurva: { marginTop: 8, marginHorizontal: 4 },
  coincCaja: { borderRadius: 14, marginTop: 12 },
  filaCoinc: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 58, paddingHorizontal: 16, paddingVertical: 8 },
  coincTitulo: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  coincSub: { fontSize: 15, lineHeight: 20, marginTop: 1 },
  coincValor: { fontSize: 16, lineHeight: 21, fontWeight: "700", fontVariant: ["tabular-nums"] },
  cabVentas: { fontSize: 13, lineHeight: 18, marginTop: 26, marginBottom: 6 },
  filaDato: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 8 },
  cerradasCab: { marginTop: 26 },
  curvaCaja: { height: 170, marginTop: 12 },
  vacia: { alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  curvaTexto: { fontSize: 15, textAlign: "center" },
  espacioBoton: { marginTop: 14 },
  grupo: { borderRadius: 14, marginTop: 14 },
  filaGrupo: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, paddingHorizontal: 16 },
  filaGrupoSep: { borderTopWidth: StyleSheet.hairlineWidth },
  filaGrupoTexto: { flex: 1, fontSize: 16, lineHeight: 21 },
  filaGrupoValor: { fontSize: 16, lineHeight: 21, fontWeight: "700", fontVariant: ["tabular-nums"] },
  sw: { width: 22, height: 3, borderRadius: 2 },
  swSp: { width: 22, height: 0, borderTopWidth: 2, borderStyle: "dotted" },
  segmentoFila: { width: 224, maxWidth: "100%", alignSelf: "flex-end", marginTop: 20, marginBottom: 6 },
  empCab: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginTop: 20, marginBottom: 2 },
  empCabTexto: { fontSize: 13, lineHeight: 18 },
  filaPosicion: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  pulsada: { opacity: 0.6 },
  filaTextos: { flex: 1, minWidth: 0 },
  posicionNombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  posicionSub: { fontSize: 15, lineHeight: 20, marginTop: 1 },
  pie: { marginTop: 10, textAlign: "center", fontSize: 13, lineHeight: 18 },
  chev: { fontSize: 22, lineHeight: 22, width: 16, textAlign: "center" },
});
