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
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useAvisosSinLeer, useYo } from "@/compartido/liga/datos";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { tinteEscudo } from "@/compartido/ui/coloresEscudo";
import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { HaloPaginador, type MandoHalo } from "@/compartido/ui/HaloPaginador";
import { Vacio } from "@/compartido/ui/Vacio";
import { CabeceraPrivadas } from "../componentes/CabeceraPrivadas";
import { PaginaLiga } from "../componentes/PaginaLiga";
import { PaginaOtraLiga } from "../componentes/PaginaOtraLiga";
import { useDetallesLigas, useMisLigas } from "../consultas/ligas";
import { suscribirLigaDestino, tomarLigaPendiente } from "../modelo/navegacion";
import { debeMontar, ligasEnVentana } from "../modelo/ventana";
import type { Miembro } from "../modelo/ranking";

/** Privadas v3: paginador horizontal por liga con halo del escudo y página final «Otra liga». */
export function PantallaPrivadas({ ligaInicialId }: { ligaInicialId?: string }) {
  const t = useTranslations();
  const router = useRouter();
  const sesion = useSesion();
  const { color } = useTema();
  const { width } = useWindowDimensions();
  const zona = useSafeAreaInsets();
  const dentro = sesion.estado === "dentro";

  const ligas = useMisLigas(dentro);
  const yo = useYo(dentro);
  const sinLeer = useAvisosSinLeer(dentro);
  const puedeCrear = Boolean(yo.data?.puede_crear_liga);

  const lista = useMemo(() => ligas.data ?? [], [ligas.data]);
  const ids = useMemo(() => lista.map((l) => l.id), [lista]);

  const [pagina, setPagina] = useState(0);
  const [refrescando, setRefrescando] = useState(false);
  const [destinoId, setDestinoId] = useState<string | null>(() => ligaInicialId ?? tomarLigaPendiente());
  const [ultimoInicial, setUltimoInicial] = useState(ligaInicialId);
  const haloRef = useRef<MandoHalo>(null);
  const paginadorRef = useRef<ComponentRef<typeof ScrollView>>(null);

  if (ligaInicialId !== ultimoInicial) {
    setUltimoInicial(ligaInicialId);
    if (ligaInicialId) setDestinoId(ligaInicialId);
  }

  useEffect(() => suscribirLigaDestino((id) => setDestinoId(id)), []);

  const totalPaginas = lista.length + 1;
  const paginaSegura = Math.max(0, Math.min(pagina, totalPaginas - 1));
  // Solo se piden la liga activa y la siguiente; con enlace directo, las de la liga destino.
  const paginaDestino = destinoId ? lista.findIndex((l) => l.id === destinoId) : -1;
  const idsVentana = ligasEnVentana(ids, paginaDestino >= 0 ? paginaDestino : paginaSegura);
  const detalles = useDetallesLigas(idsVentana, dentro && !ligas.isPending);
  const detallesPorId = useMemo(() => {
    const mapa = new Map<string, (typeof detalles)[number]>();
    idsVentana.forEach((id, i) => {
      const consulta = detalles[i];
      if (consulta) mapa.set(id, consulta);
    });
    return mapa;
  }, [detalles, idsVentana]);

  useEffect(() => {
    if (!destinoId || lista.length === 0 || width <= 0) return;
    const idx = lista.findIndex((l) => l.id === destinoId);
    if (idx < 0) return;
    const idFrame = requestAnimationFrame(() => {
      paginadorRef.current?.scrollTo({ x: idx * width, animated: false });
      haloRef.current?.mover(idx);
      setPagina(idx);
      setDestinoId(null);
    });
    return () => cancelAnimationFrame(idFrame);
  }, [destinoId, lista, width]);

  const colores = useMemo(() => {
    const deLigas = lista.map((liga) => {
      const miembros = (detallesPorId.get(liga.id)?.data?.miembros ?? []) as unknown as Miembro[];
      const escudo = miembros.find((m) => m.es_yo)?.estrategia?.escudo;
      return escudo ? tinteEscudo(escudoDeApi(escudo)) : color.accent;
    });
    return [...deLigas, color.accent];
  }, [lista, detallesPorId, color.accent]);

  const alDesplazar = useCallback(
    (ev: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (colores.length === 0 || width <= 0) return;
      const pos = ev.nativeEvent.contentOffset.x / width;
      haloRef.current?.mover(pos);
      setPagina(Math.max(0, Math.min(colores.length - 1, Math.round(pos))));
    },
    [colores.length, width],
  );

  const refrescar = useCallback(async () => {
    setRefrescando(true);
    try {
      const activa = paginaSegura < lista.length
        ? detallesPorId.get(lista[paginaSegura]!.id)
        : undefined;
      await Promise.all([
        ligas.refetch(),
        yo.refetch(),
        ...(activa ? [activa.refetch()] : []),
      ]);
    } finally {
      setRefrescando(false);
    }
  }, [detallesPorId, lista, ligas, paginaSegura, yo]);

  // En iOS la zona segura ya incluye la barra de pestañas nativa; en Android la cápsula flota por encima.
  const paddingAbajo = Platform.OS === "ios" ? zona.bottom + 14 : zona.bottom + 84;
  const abrirUnirme = useCallback(() => router.push("/privadas-hojas/unirme"), [router]);
  const abrirCrear = useCallback(() => router.push("/privadas-hojas/crear-liga"), [router]);

  return (
    <View style={[styles.raiz, { backgroundColor: color.bg }]}>
      <HaloPaginador ref={haloRef} colores={dentro ? colores : []} pagina={paginaSegura} />

      <CabeceraPrivadas
        dentro={dentro}
        puedeCrear={puedeCrear}
        sinLeer={sinLeer.data ?? 0}
        alUnirme={abrirUnirme}
        alCrear={abrirCrear}
        alAbrirAvisos={() => router.push("/avisos")}
        alEntrar={() => router.push("/(acceso)/entrar")}
      />

      <View style={[styles.cuerpo, { paddingBottom: paddingAbajo }]}>
        {sesion.estado === "cargando" || (dentro && ligas.isPending) ? (
          <View style={styles.esqueletos}>
            <Esqueleto alto={34} ancho="55%" />
            <Esqueleto alto={58} ancho="65%" />
            <Esqueleto alto={40} ancho="100%" />
            <Esqueleto alto={62} ancho="100%" />
            <Esqueleto alto={62} ancho="100%" />
          </View>
        ) : !dentro ? (
          <View style={styles.sinSesion}>
            <Text accessibilityRole="header" style={[styles.tituloGrande, { color: color.ink }]}>
              {t("app_liga_privadas_sin_sesion_t")}
            </Text>
            <Text style={[styles.frase, { color: color.ink2 }]}>
              {t("app_liga_privadas_sin_sesion_d")}
            </Text>
            <View style={styles.espacioBoton}>
              <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
            </View>
          </View>
        ) : ligas.isError || !ligas.data ? (
          <View style={styles.error}>
            <Vacio titulo={t("app_privadas_error_carga")} texto={t("app_privadas_reintentar_d")} />
            <Boton texto={t("system_error_reintentar")} onPress={() => void ligas.refetch()} />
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
              {lista.map((liga, i) => {
                const consulta = detallesPorId.get(liga.id);
                return (
                  <View key={liga.id} style={[styles.envolturaPagina, { width }]}>
                    {debeMontar(i, paginaSegura, Boolean(consulta?.data)) ? (
                      <PaginaLiga
                        id={liga.id}
                        nombreInicial={liga.nombre}
                        nMiembrosInicial={liga.n_miembros}
                        detalle={consulta?.data}
                        cargando={Boolean(consulta?.isPending)}
                        error={Boolean(consulta?.isError)}
                        refrescando={refrescando}
                        alReintentar={() => void consulta?.refetch()}
                        alRefrescar={() => void refrescar()}
                      />
                    ) : (
                      <View style={styles.hueco}>
                        <Esqueleto alto={58} ancho="65%" />
                        <Esqueleto alto={38} ancho="100%" />
                        <Esqueleto alto={60} ancho="100%" />
                      </View>
                    )}
                  </View>
                );
              })}

              <View style={[styles.envolturaPagina, { width }]}>
                <PaginaOtraLiga
                  tieneLigas={lista.length > 0}
                  puedeCrear={puedeCrear}
                  alCrear={abrirCrear}
                  alUnirme={abrirUnirme}
                />
              </View>
            </ScrollView>

            <View
              accessible
              accessibilityLabel={t("mias_pagina_de", {
                actual: paginaSegura + 1,
                total: totalPaginas,
              })}
              style={styles.indicador}
            >
              {totalPaginas > 1 &&
                Array.from({ length: totalPaginas }, (_, i) => (
                  <View
                    key={lista[i]?.id ?? "otra"}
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
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  cuerpo: { flex: 1 },
  paginador: { flex: 1 },
  envolturaPagina: { flex: 1 },
  hueco: { flex: 1, gap: 14, paddingHorizontal: 16, paddingTop: 34 },
  indicador: {
    height: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  punto: { width: 7, height: 7, borderRadius: 4 },
  esqueletos: { gap: 14, paddingHorizontal: 16, paddingTop: 18 },
  sinSesion: { flex: 1, paddingHorizontal: 16, paddingTop: 48 },
  error: { paddingHorizontal: 16, paddingTop: 24, gap: 12 },
  tituloGrande: { fontSize: 34, lineHeight: 41, fontWeight: "700", letterSpacing: -0.68 },
  frase: { fontSize: 19, lineHeight: 26, fontWeight: "500", marginTop: 12 },
  espacioBoton: { marginTop: 22 },
});
