import { useState, type ComponentProps, type ComponentType } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import Svg, { Circle, Path } from "react-native-svg";
import { porcentaje, signo, claseSigno } from "@vennett/liga-dominio";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Escudo } from "@/compartido/ui/Escudo";
import { CASA } from "@/compartido/ui/casas";
import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { HojaAcciones, type AccionHoja } from "@/compartido/ui/HojaAcciones";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Segmento } from "@/compartido/ui/Segmento";
import { Vacio } from "@/compartido/ui/Vacio";
import type { AccionCabecera } from "@/compartido/ui/accionCabecera";
import { useCopiarEstrategia, useReportarEstrategia } from "../consultas/acciones";
import { useCatalogoFicha, useFicha, useVentanaFicha } from "../consultas/ficha";
import { CarteraFicha } from "../componentes/CarteraFicha";
import { HojaCompartir } from "../componentes/HojaCompartir";
import { MetodologiaFicha } from "../componentes/MetodologiaFicha";
import { PorQueFicha } from "../componentes/PorQueFicha";
import { ResultadosFicha } from "../componentes/ResultadosFicha";
import { puedeCompartirFicha } from "../modelo/tarjeta";
import type { MercadoFicha, RendimientoFicha } from "../modelo/tipos";

type Seccion = "cartera" | "metodologia" | "resultados";
type PropsDetalle = ComponentProps<typeof PaginaDetalle> & { acciones?: AccionCabecera[] };
const PaginaConAcciones = PaginaDetalle as ComponentType<PropsDetalle>;

/** Ficha de una estrategia (maqueta R15-R23): cartera, metodología y resultados. */
export function PantallaFicha({ id, compartirAlAbrir = false }: {
  id: string;
  desde?: "liga" | "mias" | "privadas";
  compartirAlAbrir?: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const ficha = useFicha(id);
  const sesion = useSesion();
  const dentro = sesion.estado === "dentro";
  const catalogo = useCatalogoFicha(Boolean(ficha.data?.receta));
  const ventana = useVentanaFicha(id, dentro && Boolean(ficha.data?.es_dueno));
  const [seccion, setSeccion] = useState<Seccion>("cartera");
  const aviso = useToast();
  const copiar = useCopiarEstrategia();
  const reportar = useReportarEstrategia();
  const [motivos, setMotivos] = useState(false);
  const [compartir, setCompartir] = useState(compartirAlAbrir);
  const fallo = () => aviso.mostrar({ texto: t("system_operation_failed") });

  // Mantiene PaginaDetalle montada durante la carga para no alternar headerShown tras el push.
  if (ficha.isPending) {
    return (
      <PaginaDetalle titulo="">
        <View style={styles.cabeza}>
          <Esqueleto alto={58} ancho={58} />
          <View style={{ flex: 1, gap: 8 }}>
            <Esqueleto alto={28} ancho="65%" />
          </View>
        </View>
        <Esqueleto alto={48} ancho="55%" />
        <Esqueleto alto={40} ancho="100%" />
        <Esqueleto alto={180} ancho="100%" />
      </PaginaDetalle>
    );
  }

  if (ficha.isError || !ficha.data) {
    return (
      <PaginaDetalle titulo={t("app_ficha_no_disponible")}>
        <Vacio titulo={t("app_ficha_no_disponible")} />
      </PaginaDetalle>
    );
  }

  const f = ficha.data;
  const puedeCopiar = dentro && !f.es_dueno && !f.casa && f.visibilidad === "publicada" && Boolean(f.receta);
  const lanzarCopia = () => {
    copiar.mutate(id, {
      onSuccess: (nuevaId) => {
        aviso.mostrar({ texto: t("app_ficha_copiada_ok") });
        if (nuevaId) router.push(`/editar/${nuevaId}`);
      },
      onError: fallo,
    });
  };

  const menuAcciones: AccionHoja[] = [
    ...(puedeCopiar ? [{ texto: t("strategies_copy_adjust"), onPress: lanzarCopia }] : []),
    ...(dentro && !f.es_dueno ? [{ texto: t("app_ficha_reportar"), onPress: () => setMotivos(true) }] : []),
  ];
  const motivosReporte = ["app_ficha_motivo_ofensivo", "app_ficha_motivo_suplantacion", "app_ficha_motivo_spam", "app_ficha_motivo_otro"]
    .map((clave) => ({
      texto: t(clave),
      onPress: () =>
        reportar.mutate(
          { id, motivo: t(clave) },
          {
            onSuccess: () => aviso.mostrar({ texto: t("app_ficha_reportada_gracias") }),
            onError: fallo,
          },
        ),
    }));

  const jornadas = f.jornadas ?? [];
  const ultima = jornadas.length > 0 ? jornadas[jornadas.length - 1] : undefined;
  const rentUltima = ultima && ultima.rentabilidad != null ? Number(ultima.rentabilidad) : null;
  const spUltima = ultima && ultima.sp500 != null ? Number(ultima.sp500) : null;
  const mercado = (f.mercado ?? null) as MercadoFicha | null;
  const rentSemana = mercado?.rentabilidad != null ? Number(mercado.rentabilidad) : null;

  const cifra =
    rentSemana !== null && mercado?.sp500 != null
      ? {
          etiqueta: mercado.en_vivo ? t("app_ficha_esta_semana") : t("app_ficha_semana_cerrada"),
          valor: rentSemana,
          dif: mercado.diferencia != null ? Number(mercado.diferencia) : rentSemana - Number(mercado.sp500),
        }
      : rentUltima !== null
        ? {
            etiqueta: t("app_ficha_semana_cerrada"),
            valor: rentUltima,
            dif: spUltima !== null ? rentUltima - spUltima : null,
          }
        : null;

  const puedeCompartir = puedeCompartirFicha(f);
  const accionesCabecera: AccionCabecera[] = [];
  if (puedeCompartir) {
    accionesCabecera.push({
      clave: "compartir",
      etiqueta: t("ficha_compartir_aria", { name: f.nombre }),
      sf: "square.and.arrow.up",
      icono: (tinta) => (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={tinta} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M12 3v12" />
          <Path d="M7.5 7.5 12 3l4.5 4.5" />
          <Path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
        </Svg>
      ),
      onPress: () => setCompartir(true),
    });
  }
  if (f.es_dueno) {
    accionesCabecera.push({
      clave: "editar",
      etiqueta: t("app_ficha_editar"),
      sf: "pencil",
      icono: (tinta) => (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={tinta} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M4 20h4L19 9l-4-4L4 16v4Z" />
          <Path d="m13.5 6.5 4 4" />
        </Svg>
      ),
      onPress: () => router.push(`/editar/${f.id}`),
    });
  } else if (menuAcciones.length > 0) {
    accionesCabecera.push({
      clave: "mas",
      etiqueta: t("app_ficha_menu"),
      sf: "ellipsis",
      icono: (tinta) => (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill={tinta}>
          <Circle cx={5} cy={12} r={1.9} />
          <Circle cx={12} cy={12} r={1.9} />
          <Circle cx={19} cy={12} r={1.9} />
        </Svg>
      ),
      menu: menuAcciones,
    });
  }

  const tabs: { valor: Seccion; texto: string }[] = [
    { valor: "cartera", texto: t("app_ficha_cartera") },
    { valor: "metodologia", texto: t("app_ficha_metodologia") },
    { valor: "resultados", texto: t("app_ficha_resultados") },
  ];

  const colorHalo = f.casa ? CASA[f.casa].color : escudoDeApi(f.escudo).color1;
  const colorDif =
    cifra?.dif == null
      ? color.muted
      : claseSigno(cifra.dif) === "up"
        ? color.good
        : claseSigno(cifra.dif) === "dn"
          ? color.bad
          : color.muted;

  const cierreVentana = ventana.data?.fase === "cambios" ? ventana.data.cierra : null;

  return (
    <PaginaConAcciones titulo={f.nombre} tituloAlBajar haloColor={colorHalo} acciones={accionesCabecera}>
      <HojaAcciones visible={motivos} titulo={t("app_ficha_reportar_pregunta")} acciones={motivosReporte} onCerrar={() => setMotivos(false)} />
      {puedeCompartir && <HojaCompartir ficha={f} locale={locale} visible={compartir} onCerrar={() => setCompartir(false)} />}

      <View style={styles.cabeza}>
        <Escudo nombre={t("app_ficha_escudo", { nombre: f.nombre })} valor={escudoDeApi(f.escudo)} tamano={58} baldosa casa={f.casa ?? null} />
        <Text accessibilityRole="header" style={[styles.nombre, { color: color.ink }]}>{f.nombre}</Text>
      </View>

      {cifra ? (
        <View style={styles.cifra}>
          <Text style={[styles.cifraNum, { color: color.ink }]}>{porcentaje(cifra.valor, 1, locale)}</Text>
          <View style={styles.cifraMeta}>
            <Text style={[styles.cifraSub, { color: color.muted }]}>{cifra.etiqueta}</Text>
            {cifra.dif !== null && (
              <Text style={[styles.cifraDif, { color: colorDif }]}>
                {t("app_ficha_frente_sp_linea", { dif: signo(cifra.dif, 1, locale) })}
              </Text>
            )}
          </View>
        </View>
      ) : (
        <Text style={[styles.frase, { color: color.ink2 }]}>
          {f.estado === "proxima" ? t("app_ficha_cartera_prox") : t("app_ficha_cartera_hoy")}
        </Text>
      )}

      <Segmento opciones={tabs} valor={seccion} alElegir={setSeccion} />

      {seccion === "cartera" && <CarteraFicha ficha={f} locale={locale} cierreVentana={cierreVentana} />}
      {seccion === "cartera" && f.es_dueno && !f.casa && f.receta && (
        <PorQueFicha
          key={f.id}
          id={f.id}
          locale={locale}
          pesos={new Map(((f.rendimiento as RendimientoFicha | null)?.evidencia?.posiciones ?? f.posiciones)
            .map((p) => [p.ticker, Number(p.peso ?? 0)]))}
          nombres={new Map(f.posiciones.flatMap((p) => (p.nombre ? [[p.ticker, p.nombre] as const] : [])))}
        />
      )}
      {seccion === "metodologia" && (
        <MetodologiaFicha
          ficha={f}
          catalogo={catalogo.data ?? null}
          locale={locale}
          puedeCopiar={puedeCopiar}
          ocupado={copiar.isPending}
          onCopiar={lanzarCopia}
        />
      )}
      {seccion === "resultados" && <ResultadosFicha ficha={f} locale={locale} />}
    </PaginaConAcciones>
  );
}

const styles = StyleSheet.create({
  cabeza: { flexDirection: "row", alignItems: "center", gap: 14 },
  nombre: { flex: 1, fontSize: 28, lineHeight: 33, fontWeight: "700", letterSpacing: -0.5 },
  cifra: { flexDirection: "row", alignItems: "flex-end", flexWrap: "wrap", gap: 12, marginTop: -2 },
  cifraNum: { fontSize: 48, lineHeight: 50, fontWeight: "700", letterSpacing: -1.6, fontVariant: ["tabular-nums"] },
  cifraMeta: { paddingBottom: 5, gap: 1 },
  cifraSub: { fontSize: 15, lineHeight: 19 },
  cifraDif: { fontSize: 15, lineHeight: 19, fontWeight: "600", fontVariant: ["tabular-nums"] },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
});
