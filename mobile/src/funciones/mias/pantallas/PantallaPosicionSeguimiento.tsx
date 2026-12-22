import { useEffect, useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { ErrorApi } from "@/compartido/api/Api";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Vacio } from "@/compartido/ui/Vacio";
import {
  HojaEditarMovimientoSeguimiento,
  HojaMovimientoSeguimiento,
} from "../componentes/HojasSeguimiento";
import { useBorradoConDeshacer } from "../componentes/useBorradoConDeshacer";
import { useBorrarMovimiento, useDetalleCartera } from "../consultas/seguimiento";
import {
  accionesTexto,
  costePosicion,
  dolares,
  dolaresConSigno,
  fechaLarga,
  movimientosDe,
  parsearPct,
  posicionPendienteBorrado,
  porcentajeSeguimiento,
  porcentajeSinSigno,
  posicionSinMovimientos,
  precioActual,
  resultadoPosicion,
  type CompraApi,
} from "../modelo/seguimiento";

/** Detalle de una posición dentro de su cartera, con compras, ventas y dividendos. */
export function PantallaPosicionSeguimiento({
  carteraId,
  ticker,
}: {
  carteraId: string;
  ticker: string;
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const { color } = useTema();
  const aviso = useToast();
  const borrarMovimiento = useBorrarMovimiento();
  const [refrescando, setRefrescando] = useState(false);
  const [hojaMovimiento, setHojaMovimiento] = useState(false);
  const [compraEdit, setCompraEdit] = useState<CompraApi | null>(null);

  const detalleQ = useDetalleCartera(carteraId);
  // El detalle anterior solo vale si es de esta cartera: al cambiar de cartera no se mezcla.
  const detalle = detalleQ.data?.id === carteraId ? detalleQ.data : undefined;
  const posicion = detalle?.posiciones.find(
    (p) => p.ticker.toUpperCase() === ticker.toUpperCase(),
  );
  const borrado = useBorradoConDeshacer(
    detalle?.posiciones.flatMap((p) => movimientosDe(p).map((c) => c.id)) ?? [],
  );

  const textoFallo = (e: unknown) =>
    e instanceof ErrorApi ? t("seguimiento_error_generico") : e instanceof Error && e.message ? e.message : t("seguimiento_error_generico");

  // Sin alerta: el movimiento se oculta ya y el borrado sale a los 5 s si no se deshace.
  const eliminarMovimiento = (compra: CompraApi) => {
    setCompraEdit(null);
    borrado.empezar({
      clave: compra.id,
      texto: (compra.tipo ?? "compra") !== "compra"
        ? t("seguimiento_movimiento_eliminado")
        : t("seguimiento_compra_quitada"),
      enviar: async () => {
        await borrarMovimiento.mutateAsync({ carteraId, movId: compra.id });
      },
      alFallar: (e) => aviso.mostrar({ texto: textoFallo(e) }),
    });
  };

  // Si era la última compra, la posición ya no existe al refrescar: se vuelve a la cartera.
  const posicionGone = Boolean(detalle && !posicion);
  useEffect(() => {
    if (posicionGone) router.back();
  }, [posicionGone, router]);

  const alRefrescar = async () => {
    setRefrescando(true);
    try {
      await detalleQ.refetch();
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
        <Esqueleto alto={34} ancho="65%" />
        <Esqueleto alto={58} ancho="50%" />
        <Esqueleto alto={52} ancho="100%" />
        <Esqueleto alto={52} ancho="100%" />
        <Esqueleto alto={52} ancho="100%" />
      </PaginaDetalle>
    );
  }

  if (!posicion) {
    return (
      <PaginaDetalle titulo="" refreshControl={refresco}>
        <Vacio titulo={t("seguimiento_error_cargar")} />
        <Boton texto={t("seguimiento_reintentar")} onPress={() => void detalleQ.refetch()} />
      </PaginaDetalle>
    );
  }

  const movimientosOriginales = movimientosDe(posicion);
  const ocultas = new Set(
    movimientosOriginales.filter((c) => borrado.estaOculta(c.id)).map((c) => c.id),
  );
  // Nombre del detalle: sin búsqueda por empresa.
  const nombre = posicion.nombre?.trim() || posicion.ticker;

  // Borrar el último movimiento no deja una posición a cero: queda pendiente de borrado.
  if (posicionPendienteBorrado(posicion, ocultas)) {
    return (
      <PaginaDetalle titulo={nombre} refreshControl={refresco}>
        <Vacio
          titulo={t("seguimiento_pendiente_borrado_t")}
          texto={t("seguimiento_pendiente_borrado_d")}
        />
      </PaginaDetalle>
    );
  }

  const posicionVisible = ocultas.size > 0 ? posicionSinMovimientos(posicion, ocultas) : posicion;
  const precio = precioActual(posicionVisible);
  const hoy = parsearPct(posicionVisible.hoy_pct);
  const totalPct = parsearPct(posicionVisible.total_pct);
  const resultado = resultadoPosicion(posicionVisible);
  const resultadoUsd = resultado !== null ? dolaresConSigno(resultado, locale) : "-";
  const resultadoPct = totalPct !== null ? porcentajeSeguimiento(totalPct, 1, locale) : "-";
  const pesoPct = parsearPct(posicionVisible.peso);
  const realizado = Number(posicionVisible.realizado) || 0;
  const dividendos = Number(posicionVisible.dividendos) || 0;
  const cerrada = Boolean(posicionVisible.cerrada);
  const heroSub = cerrada
    ? `${t("seguimiento_usd_realizado", { usd: dolaresConSigno(realizado, locale) })}${dividendos > 0 ? `\n${t("seguimiento_usd_en_dividendos", { usd: dolaresConSigno(dividendos, locale) })}` : ""}`
    : `${t("seguimiento_usd_abierto", { usd: resultadoUsd })}${(realizado !== 0 || dividendos > 0) ? `\n${t("seguimiento_usd_realizado_div", { usd: dolaresConSigno(realizado + dividendos, locale) })}` : ""}`;
  const movimientos = movimientosDe(posicionVisible);

  const filasTuPosicion = [
    ...(cerrada
      ? [{ etiqueta: t("seguimiento_posicion_estado_cerrada"), valor: accionesTexto(posicionVisible.acciones, locale) }]
      : [
        { etiqueta: t("seguimiento_acciones_label"), valor: accionesTexto(posicionVisible.acciones, locale) },
        { etiqueta: t("seguimiento_precio_medio"), valor: dolares(Number(posicionVisible.precio_medio), locale) },
        { etiqueta: t("seguimiento_coste_total"), valor: dolares(costePosicion(posicionVisible), locale) },
        {
          etiqueta: t("seguimiento_valor_mercado"),
          valor: posicionVisible.valor != null ? dolares(Number(posicionVisible.valor), locale) : "-",
        },
        {
          etiqueta: t("seguimiento_resultado"),
          valor: t("seguimiento_resultado_junto", { usd: resultadoUsd, pct: resultadoPct }),
        },
      ]),
    ...(realizado !== 0
      ? [{ etiqueta: t("seguimiento_resultado_realizado"), valor: dolaresConSigno(realizado, locale) }]
      : []),
    ...(dividendos > 0
      ? [{ etiqueta: t("seguimiento_dividendos_cobrados"), valor: dolaresConSigno(dividendos, locale) }]
      : []),
    ...(pesoPct !== null
      ? [{ etiqueta: t("seguimiento_peso_label"), valor: porcentajeSinSigno(pesoPct, 1, locale) }]
      : []),
  ];

  return (
    <PaginaDetalle titulo={detalle.nombre} tituloAlBajar refreshControl={refresco}>
      <View style={styles.cabecera}>
        <Text accessibilityRole="header" numberOfLines={1} style={[styles.nombre, { color: color.ink }]}>
          {nombre}
        </Text>
        <Text numberOfLines={1} style={[styles.sub, { color: color.muted }]}>
          {t("seguimiento_ticker_precio_hoy", {
            ticker: posicion.ticker,
            precio: precio !== null ? dolares(precio, locale) : "-",
            hoy: hoy !== null ? porcentajeSeguimiento(hoy, 1, locale) : "-",
          })}
        </Text>
      </View>

      <View style={styles.cf}>
        {totalPct !== null ? (
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            style={[styles.cifra, { color: color.ink }]}
          >
            {porcentajeSeguimiento(totalPct, 1, locale)}
          </Text>
        ) : (
          <View style={styles.flex1} />
        )}
        <Text style={[styles.cfTexto, { color: color.ink2 }]}>{heroSub}</Text>
      </View>

      <Text style={[styles.cabGrupo, { color: color.muted }]}>{t("seguimiento_tu_posicion")}</Text>
      <View style={[styles.grupo, { backgroundColor: color.surface }]}>
        {filasTuPosicion.map((f, i) => (
          <View
            key={f.etiqueta}
            style={[
              styles.filaDato,
              i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
            ]}
          >
            <Text style={[styles.filaEtiqueta, { color: color.ink }]}>{f.etiqueta}</Text>
            <Text style={[styles.filaValor, { color: color.ink }]}>{f.valor}</Text>
          </View>
        ))}
      </View>

      <Text style={[styles.cabGrupo, { color: color.muted }]}>{t("seguimiento_movimientos")}</Text>
      <View style={[styles.grupo, { backgroundColor: color.surface }]}>
        {[...movimientos].reverse().map((c, i) => {
          const tipoM = (c.tipo ?? "compra") as "compra" | "venta" | "dividendo";
          const tituloMov = tipoM === "dividendo"
            ? t("seguimiento_tipo_dividendo")
            : tipoM === "venta"
              ? `${t("seguimiento_tipo_venta")} · ${t("seguimiento_acciones", { acciones: Number(c.acciones), texto: accionesTexto(c.acciones ?? "", locale) })}`
              : `${t("seguimiento_tipo_compra")} · ${t("seguimiento_acciones", { acciones: Number(c.acciones), texto: accionesTexto(c.acciones ?? "", locale) })}`;
          const subMov = tipoM === "venta" && c.realizado != null
            ? `${fechaLarga(c.fecha, locale)} · ${t("seguimiento_usd_realizado", { usd: dolaresConSigno(Number(c.realizado), locale) })}`
            : fechaLarga(c.fecha, locale);
          const valorMov = tipoM === "dividendo"
            ? dolaresConSigno(Number(c.importe ?? 0), locale)
            : dolares(Number(c.precio ?? 0), locale);
          return (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityLabel={t(tipoM === "dividendo"
                ? "seguimiento_editar_dividendo"
                : tipoM === "venta"
                  ? "seguimiento_editar_venta"
                  : "seguimiento_editar_compra")}
              onPress={() => setCompraEdit(c)}
              style={({ pressed }) => [
                styles.filaCompra,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                pressed && styles.pulsada,
              ]}
            >
              <View style={styles.compraTextos}>
                <Text style={[styles.compraTitulo, { color: color.ink }]}>{tituloMov}</Text>
                <Text style={[styles.compraSub, { color: color.muted }]}>{subMov}</Text>
              </View>
              <Text style={[styles.filaValor, { color: color.ink }]}>{valorMov}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.pieMovimientos, { color: color.muted }]}>{t("seguimiento_compra_ayuda")}</Text>

      <View style={styles.espacioBoton}>
        <Boton texto={t("seguimiento_registrar_operacion")} onPress={() => setHojaMovimiento(true)} />
      </View>

      <HojaMovimientoSeguimiento
        key={hojaMovimiento ? "movimiento-abierta" : "movimiento-cerrada"}
        visible={hojaMovimiento}
        onCerrar={() => setHojaMovimiento(false)}
        carteraId={carteraId}
        ticker={posicion.ticker}
        nombre={nombre}
        accionesDisponibles={Number(posicionVisible.acciones)}
        precioMedio={Number(posicionVisible.precio_medio)}
      />
      <HojaEditarMovimientoSeguimiento
        key={compraEdit ? `editar-abierta-${compraEdit.id}` : "editar-cerrada"}
        visible={compraEdit !== null}
        onCerrar={() => setCompraEdit(null)}
        carteraId={carteraId}
        compra={compraEdit}
        nombre={nombre}
        onEliminar={eliminarMovimiento}
      />
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  cabecera: { paddingTop: 6, gap: 1 },
  nombre: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5 },
  sub: { fontSize: 15, lineHeight: 20 },
  cf: { flexDirection: "row", alignItems: "flex-end", gap: 12, marginTop: 14 },
  flex1: { flex: 1 },
  cifra: {
    fontSize: 56,
    lineHeight: 56,
    fontWeight: "700",
    letterSpacing: -2,
    fontVariant: ["tabular-nums"],
  },
  cfTexto: { fontSize: 17, lineHeight: 22, fontWeight: "600", paddingBottom: 6, fontVariant: ["tabular-nums"] },
  cabGrupo: { fontSize: 13, lineHeight: 18, marginTop: 26, marginBottom: 6 },
  grupo: { borderRadius: 14 },
  filaDato: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  filaCompra: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 58,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  filaEtiqueta: { flex: 1, fontSize: 16, lineHeight: 21 },
  filaValor: { fontSize: 16, lineHeight: 21, fontWeight: "700", fontVariant: ["tabular-nums"] },
  compraTextos: { flex: 1, minWidth: 0 },
  compraTitulo: { fontSize: 16, lineHeight: 21, fontWeight: "600" },
  compraSub: { fontSize: 14, lineHeight: 19, marginTop: 1 },
  pulsada: { opacity: 0.65 },
  pieMovimientos: { fontSize: 13, lineHeight: 18, textAlign: "center", marginTop: 8, marginHorizontal: 4 },
  espacioBoton: { marginTop: 18 },
});
