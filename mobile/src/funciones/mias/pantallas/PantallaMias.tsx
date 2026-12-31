import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { jornadaDeEntrada, plazoInscripcion } from "@vennett/liga-dominio";
import { useAvisosSinLeer, usePortada, useResultadosYo } from "@/compartido/liga/datos";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { CabeceraMias } from "../componentes/CabeceraMias";
import { EsqueletoMias } from "../componentes/EsqueletoMias";
import {
  HojaCarteraSeguimiento,
  HojaCrearSeguimiento,
  HojaImportarSeguimiento,
  HojaListaSeguimiento,
} from "../componentes/HojasSeguimiento";
import { ListaSeguimiento } from "../componentes/ListaSeguimiento";
import { HaloMias, type MandoHalo } from "../componentes/HaloMias";
import { PaginaJugando } from "../componentes/PaginaJugando";
import { PaginaTexto } from "../componentes/PaginaTexto";
import { useBorradorNueva } from "../consultas/borradorNueva";
import { useResumenSeguimiento } from "../consultas/seguimiento";
import { useCatalogoAmpliadoMias } from "../consultas/catalogo";
import { useMisEstrategias } from "../consultas/estrategias";
import { useVentanas } from "../consultas/ventana";
import { clasificarEstrategias, filtrarEstrategias } from "../modelo/clasificar";
import { tinteEscudo } from "../modelo/colores";
import type { ElementoMias, FiltroMias, PeriodoMias, VentanaApi } from "../modelo/tipos";
import { SEGUIMIENTO_VISIBLE } from "../modelo/plataformaSeguimiento";
import type { VistaMias } from "../modelo/seguimiento";

const FILTRO_VACIO: Record<Exclude<FiltroMias, "todas">, [string, string]> = {
  apun: ["mias_filtro_vacio_apun_t", "mias_filtro_vacio_apun_d"],
  lista: ["mias_filtro_vacio_lista_t", "mias_filtro_vacio_lista_d"],
  borr: ["mias_filtro_vacio_borr_t", "mias_filtro_vacio_borr_d"],
};

/** Mis estrategias: una página por estrategia con paginado horizontal y halo del color del escudo. */
export function PantallaMias() {
  const t = useTranslations();
  const router = useRouter();
  const sesion = useSesion();
  const { color } = useTema();
  const { width, height, fontScale } = useWindowDimensions();
  const zona = useSafeAreaInsets();
  const dentro = sesion.estado === "dentro";

  const [vista, setVista] = useState<VistaMias>("estrategias");
  const [hojaCrear, setHojaCrear] = useState(false);
  const [tipoCrear, setTipoCrear] = useState<"cartera" | "lista" | "importar" | null>(null);
  const [filtro, setFiltro] = useState<FiltroMias>("todas");
  const [pagina, setPagina] = useState(0);
  const [periodo, setPeriodo] = usePreferencia<PeriodoMias>("mias.periodo", "T", ["T", "J"]);
  const haloRef = useRef<MandoHalo>(null);
  const paginadorRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const estrategias = useMisEstrategias(dentro);
  const resumenSeguimiento = useResumenSeguimiento(dentro && SEGUIMIENTO_VISIBLE);
  const borradorNueva = useBorradorNueva(dentro);
  const ventanas = useVentanas(dentro);
  const portada = usePortada();
  const sinLeer = useAvisosSinLeer(dentro);
  const resultados = useResultadosYo(dentro);
  const catalogo = useCatalogoAmpliadoMias(dentro);

  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const jornadaEntrada = useMemo(
    () => jornadaDeEntrada(portada.data, ahora),
    [portada.data, ahora],
  );
  const plazoEntrada = jornadaEntrada ? plazoInscripcion(jornadaEntrada.dia_inicio) : null;

  const todas = useMemo(
    () => clasificarEstrategias(estrategias.data ?? [], borradorNueva.data, t("mias_sin_nombre")),
    [estrategias.data, borradorNueva.data, t],
  );
  const filtradas = useMemo(() => filtrarEstrategias(todas, filtro), [todas, filtro]);
  const colores = useMemo(() => filtradas.map((e) => tinteEscudo(e.escudo)), [filtradas]);

  const paginaSegura = Math.max(0, Math.min(pagina, Math.max(0, filtradas.length - 1)));

  // La estrategia llega en la URL desde un aviso (id en los nuevos, nombre en los viejos):
  // se abre esa página al montar y si el parámetro cambia. Si el filtro activo la esconde,
  // el destino manda y el filtro se limpia; sin coincidencia, la página actual se queda.
  const { estrategia } = useLocalSearchParams<{ estrategia?: string }>();
  const [estrategiaPrevia, setEstrategiaPrevia] = useState<string | undefined>(undefined);
  const [aplicadaIdx, setAplicadaIdx] = useState<number | null>(null);
  if (estrategia !== estrategiaPrevia) {
    const esDestino = (e: ElementoMias) =>
      estrategia !== undefined && (e.id === estrategia || e.nombre === estrategia);
    const idxFiltrada = estrategia ? filtradas.findIndex(esDestino) : -1;
    const idxTodas = estrategia ? todas.findIndex(esDestino) : -1;
    if (estrategia === undefined || idxFiltrada >= 0 || todas.length > 0) {
      setEstrategiaPrevia(estrategia);
      if (idxFiltrada >= 0) {
        setPagina(idxFiltrada);
        setAplicadaIdx(idxFiltrada);
      } else if (idxTodas >= 0) {
        setFiltro("todas");
        setPagina(idxTodas);
        setAplicadaIdx(idxTodas);
      }
    }
  }
  useEffect(() => {
    if (aplicadaIdx !== null) {
      requestAnimationFrame(() => {
        paginadorRef.current?.scrollTo({ x: aplicadaIdx * width, animated: false });
      });
    }
  }, [aplicadaIdx, width]);
  const densidad = height <= 690 ? "muyBaja" : height <= 780 ? "baja" : "normal";
  const letraGrande = fontScale > 1.25;

  const ventanasPorId = useMemo(
    () => new Map(((ventanas.data ?? []) as VentanaApi[]).map((v) => [v.estrategia_id, v])),
    [ventanas.data],
  );
  const widgetPorId = useMemo(
    () => new Map((resultados.data?.estrategias ?? []).map((r) => [r.id, r])),
    [resultados.data?.estrategias],
  );

  const cambiarVista = useCallback((nueva: VistaMias) => {
    hapticaSeleccion();
    setVista(nueva);
  }, []);

  const cambiarFiltro = useCallback((nuevo: FiltroMias) => {
    hapticaSeleccion();
    setFiltro(nuevo);
    setPagina(0);
    paginadorRef.current?.scrollTo({ x: 0, animated: false });
  }, []);

  const alDesplazar = useCallback(
    (ev: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (colores.length === 0 || width <= 0) return;
      const pos = ev.nativeEvent.contentOffset.x / width;
      haloRef.current?.mover(pos);
      setPagina(Math.max(0, Math.min(colores.length - 1, Math.round(pos))));
    },
    [colores.length, width],
  );

  const alApuntarExito = useCallback(
    (id: string) => {
      if (filtro === "lista") {
        setFiltro("todas");
        const idx = todas.findIndex((e) => e.id === id);
        const destino = idx >= 0 ? idx : 0;
        setPagina(destino);
        requestAnimationFrame(() => {
          paginadorRef.current?.scrollTo({ x: destino * width, animated: false });
        });
      }
    },
    [filtro, todas, width],
  );

  const alternarPeriodo = useCallback(() => {
    setPeriodo(periodo === "T" ? "J" : "T");
  }, [periodo, setPeriodo]);

  const mostrarFiltro =
    dentro && vista === "estrategias" && !estrategias.isPending && !estrategias.isError && todas.length > 0;
  const coloresHalo = vista === "seguimiento" ? [color.accent] : colores;
  // En iOS la zona segura ya incluye la barra de pestañas nativa; en Android la cápsula flota por encima.
  const paddingAbajo = Platform.OS === "ios" ? zona.bottom + 14 : zona.bottom + 84;

  return (
    <View style={[styles.raiz, { backgroundColor: color.bg }]}>
      <HaloMias ref={haloRef} colores={coloresHalo} pagina={paginaSegura} />

      <CabeceraMias
        mostrarFiltro={mostrarFiltro}
        filtro={filtro}
        alCambiarFiltro={cambiarFiltro}
        // Sin vista de Seguimiento en Android: ver SEGUIMIENTO_VISIBLE en modelo/plataformaSeguimiento.
        mostrarVista={dentro && SEGUIMIENTO_VISIBLE}
        vista={vista}
        alCambiarVista={cambiarVista}
        mostrarAcciones={dentro}
        mostrarCrear={dentro}
        sinLeer={sinLeer.data ?? 0}
        alCrear={() => {
          if (vista === "seguimiento" && SEGUIMIENTO_VISIBLE) setHojaCrear(true);
          else router.push("/(pestanas)/crear");
        }}
        alAbrirAvisos={() => router.push("/avisos")}
      />

      <View style={[styles.cuerpo, { paddingBottom: paddingAbajo }]}>
        {sesion.estado === "cargando" || (dentro && vista === "estrategias" && estrategias.isPending) ? (
          <EsqueletoMias />
        ) : sesion.estado === "fuera" ? (
          <View style={styles.estadoVacio}>
            <Text style={[styles.tituloGrande, { color: color.ink }]}>{t("mias_sin_sesion_t")}</Text>
            <Text style={[styles.frase, { color: color.ink2 }]}>{t("mias_sin_sesion_d")}</Text>
            <View style={styles.espacioBoton}>
              <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
            </View>
          </View>
        ) : dentro && vista === "seguimiento" && SEGUIMIENTO_VISIBLE ? (
          <ListaSeguimiento activa onCrear={() => setHojaCrear(true)} />
        ) : estrategias.isError ? (
          <View style={styles.estadoVacio}>
            <Text style={[styles.tituloMedio, { color: color.ink }]}>{t("mias_error_t")}</Text>
            <View style={styles.espacioBoton}>
              <Boton texto={t("mias_reintentar")} onPress={() => void estrategias.refetch()} />
            </View>
          </View>
        ) : todas.length === 0 ? (
          <View style={styles.sinEstrategias}>
            <Text style={[styles.tituloGrande, { color: color.ink }]}>{t("mias_vacia_t")}</Text>
            <Text style={[styles.frase, { color: color.ink2 }]}>{t("mias_vacia_d")}</Text>
            <View style={styles.resorte} />
            <Boton
              texto={t("mias_escribir_primera")}
              onPress={() => router.push("/(pestanas)/crear")}
            />
          </View>
        ) : filtradas.length === 0 && filtro !== "todas" ? (
          <View style={styles.filtroVacio}>
            <Text style={[styles.tituloMedio, { color: color.ink }]}>{t(FILTRO_VACIO[filtro][0])}</Text>
            <Text style={[styles.frase, { color: color.ink2 }]}>{t(FILTRO_VACIO[filtro][1])}</Text>
          </View>
        ) : (
          <>
            <ScrollView
              ref={paginadorRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onScroll={alDesplazar}
              scrollEventThrottle={16}
              bounces={false}
              overScrollMode="never"
              style={styles.paginador}
            >
              {filtradas.map((el, i) => {
                const cercana = Math.abs(i - paginaSegura) <= 1;
                const resWidget = widgetPorId.get(el.id);
                const contenido =
                  el.estado === "jug" ? (
                    <PaginaJugando
                      elemento={el}
                      cercana={cercana}
                      periodo={periodo}
                      alCambiarPeriodo={alternarPeriodo}
                      ventana={ventanasPorId.get(el.id)}
                      puesto={resWidget?.puesto ?? null}
                      totalLiga={portada.data?.inscritas_en_juego ?? null}
                      vsSpWidget={resWidget?.vs_sp != null ? Number(resWidget.vs_sp) : null}
                      diaFinJornada={portada.data?.en_juego?.dia_fin ?? null}
                      densidad={densidad}
                    />
                  ) : (
                    <PaginaTexto
                      elemento={el}
                      cercana={cercana}
                      catalogo={catalogo.data}
                      proximaNumero={jornadaEntrada?.numero ?? null}
                      proximaDiaInicio={jornadaEntrada?.dia_inicio ?? null}
                      proximaCierre={plazoEntrada}
                      densidad={densidad}
                      alApuntarExito={alApuntarExito}
                    />
                  );

                return (
                  <View key={el.id} style={[styles.envolturaPagina, { width }]}>
                    {letraGrande ? (
                      <ScrollView
                        showsVerticalScrollIndicator={false}
                        contentContainerStyle={styles.scrollAccesible}
                      >
                        {contenido}
                      </ScrollView>
                    ) : (
                      contenido
                    )}
                  </View>
                );
              })}
            </ScrollView>

            <View
              accessible
              accessibilityLabel={t("mias_pagina_de", {
                actual: paginaSegura + 1,
                total: filtradas.length,
              })}
              style={styles.indicador}
            >
              {filtradas.length > 1 &&
                filtradas.map((el, i) => (
                  <View
                    key={el.id}
                    style={[
                      styles.punto,
                      { backgroundColor: color.ink, opacity: i === paginaSegura ? 1 : 0.28 },
                    ]}
                  />
                ))}
            </View>
          </>
        )}
      </View>

      {/* Sin hojas de Seguimiento en Android: ver SEGUIMIENTO_VISIBLE en modelo/plataformaSeguimiento. */}
      {SEGUIMIENTO_VISIBLE ? (
        <>
          <HojaCrearSeguimiento
            visible={hojaCrear}
            onCerrar={() => setHojaCrear(false)}
            onElegir={setTipoCrear}
          />
          <HojaCarteraSeguimiento
            key={tipoCrear === "cartera" ? "cartera-abierta" : "cartera-cerrada"}
            visible={tipoCrear === "cartera"}
            onCerrar={() => setTipoCrear(null)}
            estrategias={estrategias.data ?? []}
            cartera={null}
            onGuardada={(nuevaId) => {
              setTipoCrear(null);
              router.push({ pathname: "/seguimiento/cartera/[id]", params: { id: nuevaId } } as never);
            }}
          />
          <HojaListaSeguimiento
            key={tipoCrear === "lista" ? "lista-abierta" : "lista-cerrada"}
            visible={tipoCrear === "lista"}
            onCerrar={() => setTipoCrear(null)}
            lista={null}
            onGuardada={(nuevaId) => {
              setTipoCrear(null);
              router.push({ pathname: "/seguimiento/lista/[id]", params: { id: nuevaId } } as never);
            }}
          />
          <HojaImportarSeguimiento
            key={tipoCrear === "importar" ? "importar-abierta" : "importar-cerrada"}
            visible={tipoCrear === "importar"}
            onCerrar={() => setTipoCrear(null)}
            carteras={resumenSeguimiento.data?.carteras ?? []}
            onVerCartera={(nuevaId) => {
              setTipoCrear(null);
              router.push({ pathname: "/seguimiento/cartera/[id]", params: { id: nuevaId } } as never);
            }}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  cuerpo: { flex: 1 },
  paginador: { flex: 1 },
  envolturaPagina: { flex: 1 },
  scrollAccesible: { flexGrow: 1 },
  indicador: {
    height: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  punto: { width: 7, height: 7, borderRadius: 4 },
  estadoVacio: { flex: 1, paddingHorizontal: 16, paddingTop: 48 },
  sinEstrategias: { flex: 1, paddingHorizontal: 16, paddingTop: 30, paddingBottom: 12 },
  filtroVacio: { flex: 1, paddingHorizontal: 16, justifyContent: "center" },
  tituloGrande: { fontSize: 34, lineHeight: 41, fontWeight: "700", letterSpacing: -0.68 },
  tituloMedio: { fontSize: 26, lineHeight: 32, fontWeight: "700", letterSpacing: -0.5 },
  frase: { fontSize: 19, lineHeight: 26, fontWeight: "500", marginTop: 12 },
  espacioBoton: { marginTop: 22 },
  resorte: { flex: 1 },
});
