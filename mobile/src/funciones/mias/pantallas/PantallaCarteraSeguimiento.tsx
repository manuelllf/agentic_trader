import { useMemo, useState } from "react";
import { Alert, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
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
  HojaAddPosicionSeguimiento,
  HojaCarteraSeguimiento,
  HojaCompararSeguimiento,
} from "../componentes/HojasSeguimiento";
import { useMisEstrategias } from "../consultas/estrategias";
import {
  useBorrarCartera,
  useDetalleCartera,
  useResumenSeguimiento,
  useSerieCartera,
} from "../consultas/seguimiento";
import {
  accionesTexto,
  diferenciaSerie,
  dolares,
  nombresDePosiciones,
  nombresDePrecios,
  parsearPct,
  pctPosicion,
  porcentajeSeguimiento,
  porcentajeSinSigno,
  puntoFinalSerie,
  sinSerieEstrategia,
  tonoPct,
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
  const [hojaAddPosicion, setHojaAddPosicion] = useState(false);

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

  // En Total la serie ya viene en el detalle: la petición propia solo va en Semana.
  const serie = periodo === "total" ? detalle?.serie : serieQ.data;
  const fin = puntoFinalSerie(serie);
  const sinSerie = sinSerieEstrategia(serie, Boolean(estrategiaId));
  const nombreRef = !sinSerie && estrategiaEnlazada?.nombre
    ? estrategiaEnlazada.nombre
    : t("seguimiento_sp500");
  const dif = serie
    ? diferenciaSerie(serie, Boolean(estrategiaId) && fin.e !== null)
    : periodo === "total"
      ? parsearPct(carteraResumen?.dif)
      : null;
  const hora = detalle?.hora_consulta ?? resumen.data?.hora_consulta ?? "";
  const posiciones = detalle?.posiciones ?? [];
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
        ...(periodo === "semana" ? [serieQ.refetch()] : []),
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
            <Text style={[styles.huecoTitulo, { color: color.ink }]}>{t("seguimiento_primera_posicion_t")}</Text>
          </View>
          <Boton texto={t("seguimiento_anadir_posicion")} onPress={() => setHojaAddPosicion(true)} />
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
            <View
              accessibilityLabel={t("seguimiento_periodo_grupo")}
              style={[styles.periodoGrupo, { backgroundColor: color.surface2 }]}
            >
              {(["total", "semana"] as const).map((p) => {
                const activo = periodo === p;
                return (
                  <Pressable
                    key={p}
                    accessibilityRole="button"
                    accessibilityState={{ selected: activo }}
                    accessibilityLabel={t(p === "total" ? "seguimiento_total" : "seguimiento_semana")}
                    onPress={() => setPeriodo(p)}
                    style={[styles.periodoBoton, activo && { backgroundColor: color.raised }]}
                  >
                    <Text style={[styles.periodoTexto, { color: activo ? color.ink : color.muted }]}>
                      {t(p === "total" ? "seguimiento_total" : "seguimiento_semana")}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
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
            {posiciones.map((p, i) => {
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

          <View style={styles.espacioBoton}>
            <Boton texto={t("seguimiento_anadir_posicion")} onPress={() => setHojaAddPosicion(true)} />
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
      <HojaAddPosicionSeguimiento
        key={hojaAddPosicion ? "posicion-abierta" : "posicion-cerrada"}
        visible={hojaAddPosicion}
        onCerrar={() => setHojaAddPosicion(false)}
        carteraId={id}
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
    gap: 4,
    padding: 3,
    borderRadius: 999,
    marginBottom: 4,
    flexShrink: 0,
  },
  periodoBoton: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    justifyContent: "center",
    alignItems: "center",
  },
  periodoTexto: { fontSize: 15, fontWeight: "600" },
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
