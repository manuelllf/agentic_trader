import { useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import Svg, { Path } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { finDePlazo, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { useFichaMia } from "../consultas/ficha";
import { cambioRevisionDe, extremosCartera } from "../modelo/clasificar";
import { tinteEscudo } from "../modelo/colores";
import { tramoSerie } from "../modelo/curva";
import { cierreMercadoNY, formatearDiaHora } from "../modelo/fechas";
import type {
  ElementoMias,
  MercadoMias,
  PeriodoMias,
  PosicionMias,
  RendimientoMias,
  VentanaApi,
} from "../modelo/tipos";
import { CabeceraPagina } from "./CabeceraPagina";
import { CurvaMias } from "./CurvaMias";
import { useAccionesMia } from "./useAccionesMia";

const IOS = Platform.OS === "ios";
const VIDRIO = IOS && isLiquidGlassAvailable();

type Props = {
  elemento: ElementoMias;
  cercana: boolean;
  periodo: PeriodoMias;
  alCambiarPeriodo: () => void;
  ventana?: VentanaApi;
  puesto?: number | null;
  totalLiga?: number | null;
  vsSpWidget?: number | null;
  diaFinJornada?: string | null;
  densidad: "normal" | "baja" | "muyBaja";
};

/** Página de una estrategia en la liga: cifra frente al S&P, curva, extremos y acciones según el momento. */
export function PaginaJugando({
  elemento,
  cercana,
  periodo,
  alCambiarPeriodo,
  ventana,
  puesto,
  totalLiga,
  vsSpWidget,
  diaFinJornada,
  densidad,
}: Props) {
  const { color, esquema } = useTema();
  const t = useTranslations();
  const router = useRouter();
  const aviso = useToast();
  const locale = useLocale() === "en" ? "en" : "es";
  const [revisionAceptada, setRevisionAceptada] = useState(false);

  const ficha = useFichaMia(elemento.id, cercana);
  const conVentana = ventana?.fase === "cambios";
  // El menú deja cambiar la cartera en cualquier fase de la ventana; el botón grande, solo el fin de semana.
  const { acciones } = useAccionesMia(elemento, Boolean(ventana));

  const rendimiento = ficha.data?.rendimiento as RendimientoMias | null | undefined;
  const mercado = ficha.data?.mercado as MercadoMias | null | undefined;
  const posiciones = ficha.data?.posiciones as PosicionMias[] | undefined;

  const puntos = useMemo(
    () => tramoSerie(rendimiento?.serie ?? [], periodo),
    [rendimiento?.serie, periodo],
  );

  const diferencia = useMemo(() => {
    if (puntos.length >= 2) {
      const ult = puntos[puntos.length - 1]!;
      return ult.e - ult.s;
    }
    if (periodo === "J" && mercado?.diferencia != null) return Number(mercado.diferencia);
    if (vsSpWidget != null && Number.isFinite(vsSpWidget)) return vsSpWidget;
    return null;
  }, [puntos, periodo, mercado, vsSpWidget]);

  const extremos = useMemo(() => extremosCartera(posiciones, mercado), [posiciones, mercado]);
  const revision = useMemo(
    () => (revisionAceptada ? null : cambioRevisionDe(ventana)),
    [ventana, revisionAceptada],
  );

  const subtitulo =
    puesto != null && totalLiga != null && totalLiga > 0
      ? t("mias_puesto_liga", { puesto, total: totalLiga })
      : t("mias_en_la_liga");

  const pieTexto = useMemo(() => {
    if (conVentana && ventana?.cierra) {
      const f = formatearDiaHora(finDePlazo(ventana.cierra), locale);
      if (f) return t("mias_fija_cartera", { dia: f.diaSemana, hora: f.hora });
    }
    if (diaFinJornada) {
      const cierre = cierreMercadoNY(diaFinJornada);
      if (cierre) {
        const f = formatearDiaHora(finDePlazo(cierre.toISOString()), locale);
        if (f) return t("mias_cierra_jornada", { dia: f.diaSemana, hora: f.hora });
      }
    }
    return " ";
  }, [conVentana, ventana, diaFinJornada, locale, t]);

  // La tarjeta para compartir vive en la ficha: se abre ya desplegada.
  const alCompartir = () => router.push(`/ficha/${elemento.id}?desde=mias&compartir=1`);

  const muyBajo = densidad === "muyBaja";
  const fondoPeriodo = esquema === "oscuro" ? "rgba(243,244,244,0.09)" : "rgba(17,19,21,0.08)";

  return (
    <View style={[styles.pagina, muyBajo && styles.paginaMuyBaja]}>
      <CabeceraPagina
        nombre={elemento.nombre}
        subtitulo={subtitulo}
        escudo={elemento.escudo}
        alPulsarTitulo={() => router.push(`/ficha/${elemento.id}?desde=mias`)}
        acciones={acciones}
      />

      {ficha.isError ? (
        <View style={{ gap: 12 }}>
          <Text accessibilityRole="alert" style={{ color: color.bad }}>
            {t("app_error_generico")}
          </Text>
          <Boton texto={t("account_reintentar")} onPress={() => ficha.refetch()} />
        </View>
      ) : (
        <>
      <View style={[styles.cf, muyBajo && styles.cfMuyBajo]}>
        {diferencia != null ? (
          <>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={[styles.cifra, muyBajo && styles.cifraMuyBaja, { color: color.ink }]}
            >
              {signo(diferencia, 1, locale)}
            </Text>
            <Text style={[styles.cfTexto, { color: color.ink2 }]}>
              {t(diferencia < 0 ? "mias_puntos_bajo" : diferencia > 0 ? "mias_puntos_sobre" : "mias_puntos_igual")}
            </Text>
          </>
        ) : ficha.isPending ? (
          <Esqueleto alto={34} ancho={70} />
        ) : (
          <Text style={[styles.cifra, { color: color.ink }]}>-</Text>
        )}
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            hapticaSeleccion();
            alCambiarPeriodo();
          }}
          style={({ pressed }) => [
            styles.periodo,
            { backgroundColor: fondoPeriodo },
            pressed && styles.pulsado,
          ]}
        >
          <Text style={[styles.periodoTexto, { color: color.ink2 }]}>
            {t(periodo === "T" ? "mias_periodo_total" : "mias_periodo_semana")}
          </Text>
        </Pressable>
      </View>

      {ficha.isPending ? (
        <Esqueleto alto={160} ancho="100%" />
      ) : (
        <CurvaMias puntos={puntos} colorEscudo={tinteEscudo(elemento.escudo)} muyBajo={muyBajo} />
      )}

      {revision ? (
        <View style={[styles.mv, muyBajo && styles.mvMuyBajo]}>
          <View style={styles.col}>
            <Text style={[styles.mvSub, { color: color.muted }]}>{t("mias_sale_lunes")}</Text>
            <Text numberOfLines={1} style={[styles.mvNom, { color: color.ink }]}>
              {revision.sale.nombre}
            </Text>
            {revision.sale.motivo ? (
              <Text numberOfLines={2} style={[styles.mvSub, { color: color.muted }]}>
                {revision.sale.motivo}
              </Text>
            ) : null}
          </View>
          <View style={styles.col}>
            <Text style={[styles.mvSub, { color: color.muted }]}>{t("mias_entra")}</Text>
            <Text numberOfLines={1} style={[styles.mvNom, { color: color.ink }]}>
              {revision.entra.nombre}
            </Text>
            {revision.entra.motivo ? (
              <Text numberOfLines={1} style={[styles.mvSub, { color: color.muted }]}>
                {revision.entra.motivo}
              </Text>
            ) : null}
          </View>
        </View>
      ) : extremos ? (
        <View style={[styles.mv, muyBajo && styles.mvMuyBajo]}>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: "/ficha/empresa",
                params: { id: elemento.id, ticker: extremos.mejor.ticker },
              })
            }
            style={({ pressed }) => [styles.col, pressed && styles.pulsado]}
          >
            <Text style={[styles.mvSub, { color: color.muted }]}>{t("mias_mas_sube")}</Text>
            <Text numberOfLines={1} style={[styles.mvNom, { color: color.ink }]}>
              {extremos.mejor.nombre}
            </Text>
            <Text
              style={[
                styles.mvDato,
                { color: extremos.mejor.rentabilidad >= 0 ? color.good : color.bad },
              ]}
            >
              {`${signo(extremos.mejor.rentabilidad, 1, locale)}${locale === "en" ? "%" : "\u00A0%"}`}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: "/ficha/empresa",
                params: { id: elemento.id, ticker: extremos.peor.ticker },
              })
            }
            style={({ pressed }) => [styles.col, pressed && styles.pulsado]}
          >
            <Text style={[styles.mvSub, { color: color.muted }]}>{t("mias_mas_baja")}</Text>
            <Text numberOfLines={1} style={[styles.mvNom, { color: color.ink }]}>
              {extremos.peor.nombre}
            </Text>
            <Text
              style={[
                styles.mvDato,
                { color: extremos.peor.rentabilidad >= 0 ? color.good : color.bad },
              ]}
            >
              {`${signo(extremos.peor.rentabilidad, 1, locale)}${locale === "en" ? "%" : "\u00A0%"}`}
            </Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.mvVacio}>
          {ficha.isPending
            ? <Esqueleto alto={14} ancho={120} />
            : <Text style={[styles.mvSub, { color: color.muted }]}>-</Text>}
        </View>
      )}
        </>
      )}

      {revision ? (
        <View style={styles.dos}>
          <View style={styles.flex1}>
            <Boton
              texto={t("mias_de_acuerdo")}
              onPress={() => {
                setRevisionAceptada(true);
                aviso.mostrar({
                  texto: t("mias_entra_lunes_ok", { nombre: revision.entra.nombre }),
                });
              }}
            />
          </View>
          <View style={styles.flex1}>
            <Boton
              texto={t("mias_cambiarla")}
              neutro
              onPress={() => router.push(`/ventana/${elemento.id}`)}
            />
          </View>
        </View>
      ) : conVentana ? (
        <View style={styles.dos}>
          <View style={styles.flex1}>
            <Boton
              texto={t("mias_cambiar_cartera")}
              onPress={() => router.push(`/ventana/${elemento.id}`)}
            />
          </View>
          {VIDRIO ? (
            <GlassView style={styles.compartir} glassEffectStyle="regular" isInteractive>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("mias_compartir")}
                onPress={alCompartir}
                style={styles.compartirInterior}
              >
                <SymbolView name="square.and.arrow.up" size={20} tintColor={color.ink} />
              </Pressable>
            </GlassView>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("mias_compartir")}
              onPress={alCompartir}
              style={({ pressed }) => [
                styles.compartir,
                { backgroundColor: color.surface2 },
                pressed && styles.pulsado,
              ]}
            >
              {IOS ? (
                <SymbolView name="square.and.arrow.up" size={20} tintColor={color.ink} />
              ) : (
                <Svg
                  width={22}
                  height={22}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={color.ink}
                  strokeWidth={1.9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <Path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
                </Svg>
              )}
            </Pressable>
          )}
        </View>
      ) : (
        <Boton
          texto={t("mias_ver_cartera")}
          neutro
          onPress={() => router.push(`/ficha/${elemento.id}?desde=mias`)}
        />
      )}

      {!muyBajo && (
        <Text numberOfLines={1} style={[styles.pie, { color: color.muted }]}>
          {pieTexto}
        </Text>
      )}

    </View>
  );
}

const styles = StyleSheet.create({
  pagina: { flex: 1, paddingHorizontal: 16, paddingTop: 18 },
  paginaMuyBaja: { paddingTop: 12 },
  cf: { flexDirection: "row", alignItems: "flex-end", gap: 12, marginTop: 18 },
  cfMuyBajo: { marginTop: 10 },
  cifra: {
    fontSize: 60,
    lineHeight: 58,
    fontWeight: "700",
    letterSpacing: -2.4,
    fontVariant: ["tabular-nums"],
  },
  cifraMuyBaja: { fontSize: 48, lineHeight: 48, letterSpacing: -1.9 },
  cfTexto: { flex: 1, fontSize: 15, lineHeight: 19, paddingBottom: 4 },
  periodo: {
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 4,
  },
  periodoTexto: { fontSize: 14, fontWeight: "600" },
  mv: { flexDirection: "row", gap: 16, marginTop: 12, marginBottom: 14 },
  mvMuyBajo: { marginTop: 6, marginBottom: 10 },
  mvVacio: { minHeight: 14 },
  col: { flex: 1, gap: 1 },
  mvSub: { fontSize: 15, lineHeight: 20 },
  mvNom: { fontSize: 18, lineHeight: 23, fontWeight: "600" },
  mvDato: { fontSize: 15, lineHeight: 20, fontWeight: "600", fontVariant: ["tabular-nums"] },
  dos: { flexDirection: "row", gap: 10, alignItems: "center" },
  flex1: { flex: 1 },
  compartir: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
  },
  compartirInterior: { flex: 1, width: "100%", alignItems: "center", justifyContent: "center" },
  pie: { textAlign: "center", marginTop: 8, fontSize: 13, lineHeight: 18 },
  pulsado: { opacity: 0.7 },
});
