import { useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { fecha } from "@vennett/liga-dominio";
import type { components } from "@vennett/liga-contrato/liga";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { useListaReordenada } from "@/compartido/ui/ListaReordenada";
import { Segmento } from "@/compartido/ui/Segmento";
import { Vacio } from "@/compartido/ui/Vacio";
import { useRotarCodigo, useSalirLiga } from "../consultas/ligas";
import {
  MODOS, ordenJornada, ordenTabla, resumenPuesto, sinResultadoJornada,
  type Miembro, type Modo, type Panel,
} from "../modelo/ranking";
import { AccionesLiga, BloqueSolitario, SeccionSinResultado } from "./BloquesDetalle";
import { HeroPuesto } from "./HeroPuesto";
import { HojaCambiarCodigo, HojaInvitar, HojaOrdenar, HojaSalirLiga } from "./HojasDetalle";
import { ListaRankingLiga } from "./ListaRankingLiga";
import { PilaEscudos } from "./PilaEscudos";
import { SelectorJornada } from "./SelectorJornada";

type LigaDetalle = components["schemas"]["LigaDetalleOut"];

type Props = {
  id: string;
  nombreInicial: string;
  nMiembrosInicial: number;
  detalle?: LigaDetalle;
  cargando: boolean;
  error: boolean;
  refrescando: boolean;
  alReintentar: () => void;
  alRefrescar: () => void;
};

/** Una página del paginador de Privadas con scroll vertical propio, jornadas, ranking y hojas. */
export function PaginaLiga({
  id,
  nombreInicial,
  nMiembrosInicial,
  detalle,
  cargando,
  error,
  refrescando,
  alReintentar,
  alRefrescar,
}: Props) {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const aviso = useToast();
  const rotar = useRotarCodigo();
  const salir = useSalirLiga();

  const [panel, setPanel] = useState<Panel>("semana");
  const reorden = useListaReordenada();
  const [modo, setModo] = useState<Modo>("rent");
  const [jornadaSel, setJornadaSel] = useState<number | null>(null);
  const [hojaModo, setHojaModo] = useState(false);
  const [hojaInvitar, setHojaInvitar] = useState(false);
  const [hojaCodigo, setHojaCodigo] = useState(false);
  const [hojaSalir, setHojaSalir] = useState(false);

  const miembros = useMemo(() => (detalle?.miembros ?? []) as unknown as Miembro[], [detalle]);
  const jornadaEnCurso = detalle?.jornada_numero ?? null;
  const numerosJornadas = useMemo(() => {
    const set = new Set<number>();
    for (const j of detalle?.jornadas ?? []) set.add(j.numero);
    if (jornadaEnCurso != null) set.add(jornadaEnCurso);
    return Array.from(set).sort((a, b) => a - b);
  }, [detalle, jornadaEnCurso]);

  const jornadaActiva =
    jornadaSel !== null && numerosJornadas.includes(jornadaSel)
      ? jornadaSel
      : jornadaEnCurso ?? numerosJornadas[numerosJornadas.length - 1] ?? null;
  const esActual = jornadaEnCurso !== null && jornadaActiva === jornadaEnCurso;
  const idxJornada = jornadaActiva !== null ? numerosJornadas.indexOf(jornadaActiva) : -1;
  const infoJornada = (detalle?.jornadas ?? []).find((j) => j.numero === jornadaActiva);
  const spJornada = esActual
    ? detalle?.sp500_mes != null
      ? Number(detalle.sp500_mes)
      : infoJornada?.sp_rentabilidad != null
        ? Number(infoJornada.sp_rentabilidad)
        : null
    : infoJornada?.sp_rentabilidad != null
      ? Number(infoJornada.sp_rentabilidad)
      : null;

  const modoActivo: Modo = MODOS[panel].includes(modo) ? modo : "rent";
  const filas = useMemo(
    () => (panel === "semana" ? ordenJornada(miembros, jornadaActiva, esActual) : ordenTabla(miembros)),
    [miembros, panel, jornadaActiva, esActual],
  );
  const pendientes = useMemo(
    () => sinResultadoJornada(miembros, panel, jornadaActiva, esActual),
    [miembros, panel, jornadaActiva, esActual],
  );
  const puesto = useMemo(
    () => resumenPuesto(filas, miembros, panel, jornadaActiva, esActual),
    [filas, miembros, panel, jornadaActiva, esActual],
  );

  const nombre = detalle?.nombre ?? nombreInicial;
  const nMiembros = detalle?.n_miembros ?? nMiembrosInicial;
  const estrategiaYo = miembros.find((m) => m.es_yo)?.estrategia?.nombre;
  const subtitulo = estrategiaYo
    ? t("app_liga_privadas_personas_con", { n: nMiembros, estrategia: estrategiaYo })
    : t("app_liga_privadas_personas", { n: nMiembros });

  const abrirMiembros = () => router.push({ pathname: "/privadas-hojas/miembros", params: { id } });
  const abrirCompara = () => router.push("/privadas-hojas/como-compara");
  const fallo = (e: Error) => aviso.mostrar({ texto: e.message });

  const pie = panel !== "semana" || !detalle
    ? null
    : esActual && detalle.en_vivo
      ? t("app_liga_privadas_pie_vivo")
      : jornadaActiva !== null
        ? t("app_liga_privadas_pie_jornada", { numero: jornadaActiva })
        : detalle.datos_hasta
          ? t("app_liga_privadas_pie_cierre", { fecha: fecha(detalle.datos_hasta, new Date(), locale) })
          : null;

  return (
    <>
      {/* Rebote nativo en los bordes (iOS) y halo en Android, sin pelear con el refresco. */}
      <ScrollView
        bounces={true}
        overScrollMode="always"
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        contentContainerStyle={styles.contenido}
        refreshControl={<RefreshControl refreshing={refrescando} onRefresh={alRefrescar} tintColor={color.accent} />}
      >
        <View style={styles.top}>
          <View style={styles.topTexto}>
            <Text numberOfLines={1} style={[styles.nombreLiga, { color: color.ink }]}>{nombre}</Text>
            <Text numberOfLines={2} style={[styles.subLiga, { color: color.muted }]}>{subtitulo}</Text>
          </View>
          {miembros.length > 0 && (
            <PilaEscudos miembros={miembros} nombreLiga={nombre} alPulsar={abrirMiembros} />
          )}
        </View>

        {cargando && !detalle ? (
          <View style={styles.esqueletos}>
            <Esqueleto alto={58} ancho="65%" />
            <Esqueleto alto={38} ancho="100%" />
            <Esqueleto alto={60} ancho="100%" />
            <Esqueleto alto={60} ancho="100%" />
          </View>
        ) : error && !detalle ? (
          <View style={styles.error}>
            <Vacio titulo={t("app_privadas_error_liga")} texto={t("app_privadas_reintentar_d")} />
            <Boton texto={t("system_error_reintentar")} onPress={alReintentar} />
          </View>
        ) : detalle && detalle.n_miembros <= 1 ? (
          <BloqueSolitario
            codigo={detalle.codigo}
            esDueno={detalle.es_dueno}
            alInvitar={() => setHojaInvitar(true)}
            alCambiarCodigo={() => setHojaCodigo(true)}
            alCompara={abrirCompara}
            alSalir={() => setHojaSalir(true)}
          />
        ) : detalle ? (
          <>
            <HeroPuesto resumen={puesto} panel={panel} jornadaNumero={jornadaActiva} esActual={esActual} />
            <Segmento
              opciones={[
                { valor: "semana", texto: t("app_liga_privadas_por_jornada") },
                { valor: "tabla", texto: t("app_liga_privadas_temporada") },
              ]}
              valor={panel}
              alElegir={(v: Panel) => {
                // Solo este cambio reordena; cambiar el modo conserva el orden.
                if (v !== panel) {
                  reorden.alCambiarVista();
                  setPanel(v);
                }
              }}
              estilo={styles.segmento}
            />
            {panel === "semana" && jornadaActiva !== null && (
              <SelectorJornada
                numero={jornadaActiva}
                total={detalle.jornada_total ?? jornadaActiva}
                enCurso={esActual && (detalle.en_vivo || infoJornada?.estado === "formada")}
                sp={spJornada}
                puedeAnterior={idxJornada > 0}
                puedeSiguiente={idxJornada >= 0 && idxJornada < numerosJornadas.length - 1}
                alAnterior={() => {
                  if (idxJornada > 0) setJornadaSel(numerosJornadas[idxJornada - 1]!);
                }}
                alSiguiente={() => {
                  if (idxJornada >= 0 && idxJornada < numerosJornadas.length - 1) {
                    setJornadaSel(numerosJornadas[idxJornada + 1]!);
                  }
                }}
              />
            )}

            <ListaRankingLiga
              reorden={reorden}
              filas={filas}
              nMiembros={detalle.n_miembros}
              panel={panel}
              modoActivo={modoActivo}
              jornadaActiva={jornadaActiva}
              esActual={esActual}
              alCambiarModo={setModo}
              alAbrirOrdenar={() => setHojaModo(true)}
              alAbrirFicha={(estId) => router.push(`/ficha/${estId}?desde=privadas`)}
              alAvisarPrivada={() => aviso.mostrar({ texto: t("app_liga_privadas_es_privada") })}
            />
            <SeccionSinResultado
              pendientes={pendientes}
              jornada={jornadaActiva}
              alCrear={() => router.push("/(pestanas)/crear")}
            />
            <AccionesLiga
              esDueno={detalle.es_dueno}
              nMiembros={detalle.n_miembros}
              pie={pie}
              alInvitar={() => setHojaInvitar(true)}
              alMiembros={abrirMiembros}
              alCompara={abrirCompara}
              alSalir={() => setHojaSalir(true)}
            />
          </>
        ) : null}
      </ScrollView>

      <HojaOrdenar
        visible={hojaModo}
        panel={panel}
        modoActivo={modoActivo}
        alElegir={setModo}
        onCerrar={() => setHojaModo(false)}
      />
      {detalle?.es_dueno && (
        <HojaInvitar
          visible={hojaInvitar}
          nombreLiga={detalle.nombre}
          codigo={detalle.codigo}
          onPedirCambio={() => {
            setHojaInvitar(false);
            setTimeout(() => setHojaCodigo(true), 0);
          }}
          onCerrar={() => setHojaInvitar(false)}
        />
      )}
      <HojaCambiarCodigo
        visible={hojaCodigo}
        cargando={rotar.isPending}
        onConfirmar={() => {
          rotar.mutate(id, {
            onSuccess: () => {
              setHojaCodigo(false);
              setTimeout(() => setHojaInvitar(true), 0);
            },
            onError: fallo,
          });
        }}
        onCerrar={() => setHojaCodigo(false)}
      />
      <HojaSalirLiga
        visible={hojaSalir}
        cargando={salir.isPending}
        onConfirmar={() => {
          salir.mutate(id, {
            onSuccess: () => setHojaSalir(false),
            onError: fallo,
          });
        }}
        onCerrar={() => setHojaSalir(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  contenido: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  topTexto: { flex: 1, minWidth: 0 },
  nombreLiga: { fontSize: 24, lineHeight: 28, fontWeight: "700", letterSpacing: -0.36 },
  subLiga: { fontSize: 15, lineHeight: 19, marginTop: 2 },
  esqueletos: { gap: 14, marginTop: 20 },
  error: { gap: 12, marginTop: 20 },
  segmento: { marginTop: 16 },
});
