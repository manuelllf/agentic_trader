import { useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { porcentaje, signo } from "@vennett/liga-dominio";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Campana } from "@/compartido/ui/Campana";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { PaginaNivel } from "@/compartido/ui/PaginaNivel";
import { Escudo } from "@/compartido/ui/Escudo";
import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import type { AccionHoja } from "@/compartido/ui/HojaAcciones";
import { BotonCabecera } from "@/compartido/ui/BotonCabecera";
import { MenuFlotante } from "@/compartido/ui/MenuFlotante";
import Svg, { Circle, Path } from "react-native-svg";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Pildora } from "@/compartido/ui/Pildora";
import { Vacio } from "@/compartido/ui/Vacio";
import { useBorrarEstrategia, useApuntar, useCadaDia1, useDesapuntar } from "@/compartido/liga/estrategias";
import { useMisEstrategias } from "../consultas/estrategias";
import { usePortada, useAvisosSinLeer, useResultadosYo } from "@/compartido/liga/datos";
import { useVentanas } from "../consultas/ventana";

type Estrategia = NonNullable<ReturnType<typeof useMisEstrategias>["data"]>[number];

/** Mis estrategias, como la web: en la semana, la próxima jornada y los borradores, con sus avisos y menú. */
export function PantallaMias() {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const sesion = useSesion();
  const { color } = useTema();
  const dentro = sesion.estado === "dentro";
  const estrategias = useMisEstrategias(dentro);
  const ventanas = useVentanas(dentro);
  const portada = usePortada();
  const sinLeer = useAvisosSinLeer(dentro);
  const resultados = useResultadosYo(dentro);
  const [dato, setDato] = usePreferencia<"vs" | "rent">("mias.dato", "vs", ["vs", "rent"]);
  const ciclarDato = () => { hapticaSeleccion(); setDato(dato === "vs" ? "rent" : "vs"); };

  if (sesion.estado === "cargando") return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;
  if (sesion.estado === "fuera") {
    return (
      <PaginaNivel titulo={t("app_pestana_mias")}>
        <Vacio titulo={t("app_mias_sin_sesion_t")} texto={t("app_mias_sin_sesion_d")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
      </PaginaNivel>
    );
  }

  const lista = estrategias.data ?? [];
  const cierres = new Map((ventanas.data ?? []).map((v) => [v.estrategia_id, v.cierra]));
  const conVentana = (id: string) => cierres.has(id);
  const porId = new Map((resultados.data?.estrategias ?? []).map((r) => [r.id, r]));
  const enSemana = lista.filter((e) => e.estado === "jugando");
  const proxima = lista.filter((e) => e.estado === "apuntada");
  const borradores = lista.filter((e) => e.estado === "borrador");
  const sp = portada.data?.en_juego?.sp_rentabilidad ?? null;
  const cierre = portada.data?.ultima_cerrada?.jornada.dia_fin;
  const fecha = (iso: string, opciones: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString(locale, opciones);

  const etiqueta = (e: Estrategia): string => {
    const cierra = cierres.get(e.id);
    if (cierra) return t("app_mias_cambios_hasta", { fecha: fecha(cierra, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) });
    if (e.estado === "apuntada") return t("app_mias_entra_proxima");
    if (e.estado === "borrador") return t("app_mias_sin_apuntar");
    return t(`app_estado_${e.estado}`);
  };

  const nVentanas = cierres.size;
  const baseSubtitulo = lista.length === 0 ? undefined : lista.length === 1 ? t("app_mias_n_una") : t("app_mias_n", { n: lista.length });
  const subtitulo = baseSubtitulo && nVentanas > 0
    ? `${baseSubtitulo} · ${t("app_mias_con_novedades", { n: nVentanas })}`
    : baseSubtitulo;

  return (
    <PaginaNivel
      titulo={t("app_mias_titulo")}
      subtitulo={subtitulo}
      derecha={
        <>
          <BotonCabecera etiqueta={t("app_mias_crear")} alPulsar={() => router.push("/(pestanas)/crear")}>
            <Svg width={24} height={24} viewBox="0 0 24 24">
              <Path d="M12 5v14M5 12h14" fill="none" stroke={Platform.OS === "android" ? color.ink : color.accent} strokeWidth={2} strokeLinecap="round" />
            </Svg>
          </BotonCabecera>
          <Campana sinLeer={sinLeer.data ?? 0} alPulsar={() => router.push("/avisos")} />
        </>
      }
    >
      {estrategias.isPending ? (
        <View style={{ gap: 12, paddingVertical: 8 }}>
          <Esqueleto alto={60} ancho="100%" />
          <Esqueleto alto={60} ancho="100%" />
          <Esqueleto alto={60} ancho="100%" />
        </View>
      ) :
        estrategias.isError || !estrategias.data ? <Vacio titulo={t("league_error_clasificacion")} /> :
        lista.length === 0 ? (
          <View style={{ gap: 16 }}>
            <Vacio titulo={t("app_mias_vacia_t")} texto={t("app_mias_vacia_d")} />
            <Boton texto={t("strategies_create_first")} onPress={() => router.push("/(pestanas)/crear")} />
          </View>
        ) :
        <View style={{ gap: 16 }}>
          {enSemana.length > 0 && (
            <Grupo
              titulo={sp !== null ? t("app_mias_semana_sp", { sp: signo(Number(sp), 1, locale) }) : t("app_mias_semana")}
              derecha={dato === "rent" ? t("league_orden_rentabilidad") : t("app_mias_vs_sp")}
              alPulsarDerecha={ciclarDato}
              dato={dato}
              alCiclarDato={ciclarDato}
              estrategias={enSemana}
              etiqueta={etiqueta}
              conVentana={conVentana}
              porId={porId}
            />
          )}
          {proxima.length > 0 && <Grupo titulo={t("app_mias_proxima")} estrategias={proxima} etiqueta={etiqueta} conVentana={conVentana} porId={porId} />}
          {borradores.length > 0 && <Grupo titulo={t("app_mias_grupo_borradores")} estrategias={borradores} etiqueta={etiqueta} conVentana={conVentana} porId={porId} />}
          {cierre && (
            <Text style={{ color: color.muted, fontSize: 13 }}>
              {t("app_mias_ultimos_cierres", { fecha: fecha(cierre, { day: "numeric", month: "long" }) })}
            </Text>
          )}
        </View>}
    </PaginaNivel>
  );
}

type Resultado = { vs_sp?: string | null; rentabilidad?: string | null; puesto?: number | null };

function Grupo({ titulo, derecha, alPulsarDerecha, dato = "vs", alCiclarDato, estrategias, etiqueta, conVentana, porId }: {
  titulo: string;
  derecha?: string;
  alPulsarDerecha?: () => void;
  dato?: "vs" | "rent";
  alCiclarDato?: () => void;
  estrategias: Estrategia[];
  etiqueta: (e: Estrategia) => string;
  conVentana: (id: string) => boolean;
  porId: Map<string, Resultado>;
}) {
  const { color } = useTema();
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.grupoCabecera}>
        <Text numberOfLines={1} style={[styles.grupoTitulo, { color: color.muted }]}>{titulo}</Text>
        {derecha ? (
          alPulsarDerecha ? (
            <Pressable accessibilityRole="button" onPress={alPulsarDerecha} hitSlop={8}>
              <Text style={[styles.grupoTitulo, styles.grupoDerecha, { color: color.accent, fontWeight: "600" }]}>{derecha}</Text>
            </Pressable>
          ) : (
            <Text style={[styles.grupoTitulo, styles.grupoDerecha, { color: color.muted }]}>{derecha}</Text>
          )
        ) : null}
      </View>
      <Lista>
        {estrategias.map((e) => (
          <FilaMia
            key={e.id}
            estrategia={e}
            subtitulo={etiqueta(e)}
            conVentana={conVentana(e.id)}
            resultado={porId.get(e.id)}
            dato={dato}
            alCiclarDato={alCiclarDato}
          />
        ))}
      </Lista>
    </View>
  );
}

function FilaMia({ estrategia: e, subtitulo, conVentana, resultado, dato, alCiclarDato }: {
  estrategia: Estrategia;
  subtitulo: string;
  conVentana: boolean;
  resultado?: Resultado;
  dato: "vs" | "rent";
  alCiclarDato?: () => void;
}) {
  const router = useRouter();
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const [abierta, setAbierta] = useState<number | null>(null);
  const acciones = useAccionesEstrategia(e, conVentana);
  const apuntar = useApuntar();
  const aviso = useToast();
  const vs = resultado?.vs_sp == null ? null : Number(resultado.vs_sp);
  const rent = resultado?.rentabilidad == null ? null : Number(resultado.rentabilidad);
  const textoPildora = dato === "rent" && rent !== null && !Number.isNaN(rent)
    ? porcentaje(rent, 1, locale)
    : vs !== null && !Number.isNaN(vs)
      ? signo(vs, 1, locale)
      : null;
  const borrador = e.estado === "borrador";
  const puesto = resultado?.puesto != null && e.estado === "jugando" ? t("app_privadas_puesto", { n: resultado.puesto }) : null;
  return (
    <>
      <Fila
        fuerte
        inicio={<Escudo nombre={e.nombre} valor={escudoDeApi(e.escudo)} baldosa tamano={32} />}
        titulo={e.nombre}
        subtitulo={puesto ? `${subtitulo} · ${puesto}` : subtitulo}
        alPulsar={() => router.push(borrador ? `/editar/${e.id}` : `/ficha/${e.id}?desde=mias`)}
        final={
          <View style={styles.final}>
            {borrador ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => apuntar.mutate(e.id, {
                  onSuccess: () => aviso.mostrar({ texto: t("app_mias_apuntada_ok", { nombre: e.nombre }) }),
                  onError: () => aviso.mostrar({ texto: t("system_operation_failed") }),
                })}
                style={[styles.apuntar, { backgroundColor: color.accentBg, borderRadius: medidas.controlRadius }]}
              >
                <Text style={{ color: color.accent, fontWeight: "600", fontSize: medidas.infoSize }}>{t("app_mias_apuntar")}</Text>
              </Pressable>
            ) : textoPildora !== null ? (
              <Pressable accessibilityRole="button" onPress={alCiclarDato} disabled={!alCiclarDato} hitSlop={6}>
                <Pildora texto={textoPildora} tono={vs !== null && vs >= 0 ? "bien" : "mal"} solida />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("app_mias_menu_abrir", { nombre: e.nombre })}
              onPress={(ev) => setAbierta(ev.nativeEvent.pageY + 18)}
              hitSlop={8}
              style={styles.masOpciones}
            >
              <Svg width={22} height={22} viewBox="0 0 24 24" fill={color.muted}>
                <Circle cx={5} cy={12} r={1.8} />
                <Circle cx={12} cy={12} r={1.8} />
                <Circle cx={19} cy={12} r={1.8} />
              </Svg>
            </Pressable>
          </View>
        }
      />
      <MenuFlotante visible={abierta !== null} arriba={abierta ?? undefined} acciones={acciones} onCerrar={() => setAbierta(null)} />
    </>
  );
}

/** Acciones del menú de fila (pantalla 22): apuntar o quitar, revisar o mantener, editar y borrar. */
function useAccionesEstrategia(e: Estrategia, conVentana: boolean): AccionHoja[] {
  const t = useTranslations();
  const router = useRouter();
  const aviso = useToast();
  const apuntar = useApuntar();
  const desapuntar = useDesapuntar();
  const cadaDia1 = useCadaDia1();
  const borrar = useBorrarEstrategia();
  const fallo = () => aviso.mostrar({ texto: t("system_operation_failed") });
  const esBorrador = e.estado === "borrador";
  const otroCiclo = e.cada_dia_1 === "revisar" ? "mantener" : "revisar";

  const confirmarBorrar = () => Alert.alert(
    t("app_mias_borrar_t", { nombre: e.nombre }), t("app_mias_borrar_d"), [
      { text: t("app_mias_menu_cancelar"), style: "cancel" },
      { text: t("app_mias_menu_borrar"), style: "destructive", onPress: () => borrar.mutate(e.id, {
        onSuccess: () => aviso.mostrar({ texto: t("app_mias_borrada_ok", { nombre: e.nombre }) }),
        onError: fallo,
      }) },
    ]);

  return [
    ...(conVentana ? [{ texto: t("app_mias_menu_ventana"), icono: icono(ICONOS.ventana), onPress: () => router.push(`/ventana/${e.id}`) }] : []),
    ...(esBorrador ? [{ texto: t("app_mias_menu_apuntar"), icono: icono(ICONOS.apuntar), onPress: () => apuntar.mutate(e.id, {
      onSuccess: () => aviso.mostrar({ texto: t("app_mias_apuntada_ok", { nombre: e.nombre }) }),
      onError: fallo,
    }) }] : []),
    // Quitar solo cabe antes de la formación: una estrategia jugando se cambia desde la ventana.
    ...(e.estado === "apuntada" ? [{ texto: t("app_mias_menu_quitar"), icono: icono(ICONOS.quitar), onPress: () => desapuntar.mutate(e.id, {
      onSuccess: () => aviso.mostrar({ texto: t("app_mias_quitada_ok", { nombre: e.nombre }) }),
      onError: fallo,
    }) }] : []),
    { texto: t("app_mias_menu_editar"), icono: icono(ICONOS.editar), onPress: () => router.push(`/editar/${e.id}`) },
    { texto: t(otroCiclo === "mantener" ? "app_mias_menu_mantener" : "app_mias_menu_revisar"), icono: icono(ICONOS.ciclo), onPress: () => cadaDia1.mutate({ id: e.id, opcion: otroCiclo }, { onError: fallo }) },
    { texto: t("app_mias_menu_borrar"), destructiva: true, icono: icono(ICONOS.borrar), onPress: confirmarBorrar },
  ];
}

// Iconos de trazo del menú de fila, como los de la maqueta (`.pv-menu button svg`).
const ICONOS = {
  ventana: ["M7 7h11l-3-3", "M17 17H6l3 3"],
  apuntar: ["M12 8v8M8 12h8", "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Z"],
  quitar: ["M8 12h8", "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Z"],
  editar: ["M4 20h4L19 9l-4-4L4 16v4Z", "m13.5 6.5 4 4"],
  ciclo: ["M20 11a8 8 0 1 0-2.3 5.7", "M20 4v7h-7"],
  borrar: ["M4 7h16", "M10 11v6M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"],
} as const;

function icono(trazos: readonly string[]) {
  function Icono(tinta: string) {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={tinta} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
        {trazos.map((d) => <Path key={d} d={d} />)}
      </Svg>
    );
  }
  return Icono;
}

const styles = StyleSheet.create({
  pagina: { padding: 20, gap: 16 },
  cabecera: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  titulo: { fontWeight: "700", flexShrink: 1 },
  acciones: { flexDirection: "row", alignItems: "center", gap: 6 },
  boton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  punto: { position: "absolute", top: 10, right: 10, width: 9, height: 9, borderRadius: 5 },
  grupoCabecera: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 },
  grupoTitulo: { flex: 1, fontSize: 13, lineHeight: 18 },
  grupoDerecha: { flex: 0, width: 74, textAlign: "center" },
  final: { flexDirection: "row", alignItems: "center", gap: 6 },
  apuntar: { paddingHorizontal: 12, minHeight: 34, justifyContent: "center" },
  masOpciones: { width: 32, height: 44, alignItems: "center", justifyContent: "center" },
});
