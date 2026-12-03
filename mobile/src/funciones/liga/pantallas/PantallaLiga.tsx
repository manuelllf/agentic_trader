import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocale, useTranslations } from "use-intl";
import { useRouter } from "expo-router";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { CabeceraMarca } from "@/compartido/ui/CabeceraMarca";
import { Sparkline } from "@/compartido/ui/Sparkline";
import { Escudo } from "@/compartido/ui/Escudo";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Pildora, type Tono } from "@/compartido/ui/Pildora";
import { Vacio } from "@/compartido/ui/Vacio";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { TarjetaJornadas } from "../componentes/TarjetaJornadas";
import { useJornadasCerradas, type Signo, type VistaJornada } from "../consultas/jornadas";
import { useAvisosSinLeer } from "../consultas/avisos";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { Boton } from "@/compartido/ui/Boton";
import { useClasificacion, useJornada, usePortada } from "../consultas/publico";

type Vista = "semana" | "clasificacion";

type Metrica = "rentabilidad" | "puntos";
const METRICAS: readonly Metrica[] = ["rentabilidad", "puntos"];

const TONO: Record<"up" | "dn" | "fl", Tono> = { up: "bien", dn: "mal", fl: "neutro" };

/** Pantalla de Liga: jornada en juego, con la vista de la semana o la clasificación completa. */
export function PantallaLiga() {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const zona = useSafeAreaInsets();
  const [vista, setVista] = useState<Vista>("semana");
  const [metrica, setMetrica] = usePreferencia<Metrica>("ranking.metrica", "rentabilidad", METRICAS);
  const portada = usePortada();
  const sesion = useSesion();
  const sinLeer = useAvisosSinLeer(sesion.estado === "dentro");
  const jornadaId = portada.data?.en_juego?.id ?? portada.data?.ultima_cerrada?.jornada.id;
  const semana = useJornada(jornadaId);
  const clasificacion = useClasificacion();

  const cerradas = useJornadasCerradas(9);
  const enJuego = portada.data?.en_juego;
  const jornadasTarjeta = useMemo<VistaJornada[]>(() => {
    const lista = [...(cerradas.data ?? [])];
    // La jornada en juego sale de la misma pantalla: no se pide dos veces.
    if (enJuego && semana.data) {
      const filas = semana.data.filas;
      const signos: Signo[] = filas.map((f) => {
        if (f.dif_sp === null || f.dif_sp === undefined) return "0";
        const dif = Number(f.dif_sp);
        return dif > 0 ? "+" : dif < 0 ? "-" : "0";
      });
      const sp = semana.data.jornada.sp_rentabilidad == null ? null : Number(semana.data.jornada.sp_rentabilidad);
      lista.push({ id: enJuego.id, numero: enJuego.numero, enJuego: true, signos, ganan: signos.filter((x) => x === "+").length, total: filas.length, sp });
    }
    return lista.slice(-10);
  }, [cerradas.data, enJuego, semana.data]);

  const numero = portada.data?.en_juego?.numero ?? portada.data?.ultima_cerrada?.jornada.numero;
  const total = portada.data?.temporada?.n_jornadas;
  const subtitulo = numero !== undefined && total !== undefined
    ? t("league_jornada_de", { round: numero, total })
    : undefined;

  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg, paddingTop: zona.top + 8 }]}>
      <CabeceraMarca anio={new Date().getFullYear()} avisosSinLeer={sinLeer.data ?? 0} />
      <Text accessibilityRole="header" style={{ color: color.ink, fontSize: 32, fontWeight: "700", letterSpacing: -0.6 }}>{t("common_liga")}</Text>
      {subtitulo && <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{subtitulo}</Text>}

      <View style={[styles.segmento, { backgroundColor: color.surface }]} accessibilityRole="tablist">
        <Segmento texto={t("league_este_mes")} activo={vista === "semana"} alPulsar={() => setVista("semana")} />
        <Segmento texto={t("league_clasificacion")} activo={vista === "clasificacion"} alPulsar={() => setVista("clasificacion")} />
      </View>

      {jornadasTarjeta.length > 0 && <TarjetaJornadas jornadas={jornadasTarjeta} sp={semana.data?.jornada.sp_rentabilidad} locale={locale} />}

      {vista === "semana" ? (
        semana.isPending ? <Esqueletos /> :
        semana.isError || !semana.data ? <Error alReintentar={() => semana.refetch()} /> :
        semana.data.filas.length === 0 ? <Vacio titulo={t("league_sin_jornada_titulo")} texto={t("league_sin_jornada_texto")} /> :
        <Lista>
          {semana.data.filas.map((fila, indice) => {
            const dif = fila.dif_sp === null || fila.dif_sp === undefined ? null : Number(fila.dif_sp);
            const clase = dif === null ? "fl" : claseSigno(dif);
            return (
              <Fila
                key={fila.equipo.id ?? fila.equipo.nombre}
                titulo={fila.equipo.nombre}
                inicio={<Text style={[styles.posicion, { color: color.muted }]}>{indice + 1}</Text>}
                alPulsar={fila.equipo.id ? () => router.push(`/ficha/${fila.equipo.id}`) : undefined}
                subtitulo={fila.rentabilidad ? porcentaje(Number(fila.rentabilidad), 1, locale) : undefined}
                final={
                  <View style={styles.final}>
                    <Sparkline valores={fila.serie} />
                    <Escudo nombre={fila.equipo.nombre} color1={fila.equipo.escudo.color1} color2={fila.equipo.escudo.color2} iniciales={fila.equipo.escudo.iniciales} />
                    <Pildora texto={dif === null ? "—" : signo(dif, 1, locale)} tono={TONO[clase]} />
                  </View>
                }
              />
            );
          })}
        </Lista>
      ) : (
        clasificacion.isPending ? <Esqueletos /> :
        clasificacion.isError || !clasificacion.data ? <Error alReintentar={() => clasificacion.refetch()} /> :
        clasificacion.data.filas.length === 0 ? <Vacio titulo={t("league_sin_clasificacion")} texto={t("league_clasificacion_vacia_sin_apuntadas")} /> :
        <View style={{ gap: 12 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => Alert.alert(t("app_ranking_cambiar"), undefined, [
              { text: t("app_ranking_rentabilidad"), onPress: () => setMetrica("rentabilidad") },
              { text: t("app_ranking_puntos"), onPress: () => setMetrica("puntos") },
              { text: t("app_ranking_cancelar"), style: "cancel" },
            ])}
            style={styles.orden}
          >
            <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>
              {t("app_ranking_orden", { metrica: metrica === "rentabilidad" ? t("app_ranking_rentabilidad") : t("app_ranking_puntos") })}
            </Text>
          </Pressable>
          <Lista>
            {[...clasificacion.data.filas]
              .sort((a, b) => metrica === "puntos"
                ? b.puntos - a.puntos
                : Number(b.acumulado?.rentabilidad ?? 0) - Number(a.acumulado?.rentabilidad ?? 0))
              .map((fila, indice) => (
                <Fila
                  key={fila.equipo.id ?? fila.equipo.nombre}
                  titulo={fila.equipo.nombre}
                  inicio={<Text style={[styles.posicion, { color: color.muted }]}>{indice + 1}</Text>}
                  alPulsar={fila.equipo.id ? () => router.push(`/ficha/${fila.equipo.id}`) : undefined}
                  subtitulo={metrica === "puntos" ? `${fila.puntos} · ${fila.ganadas}-${fila.empatadas}-${fila.perdidas}` : porcentaje(Number(fila.acumulado?.rentabilidad ?? 0), 1, locale)}
                  final={<Pildora texto={signo(Number(fila.dif_sp), 1, locale)} tono={TONO[claseSigno(Number(fila.dif_sp))]} />}
                />
              ))}
          </Lista>
        </View>
      )}
    </ScrollView>
  );
}

function Segmento({ texto, activo, alPulsar }: { texto: string; activo: boolean; alPulsar: () => void }) {
  const { color, medidas } = useTema();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: activo }}
      onPress={alPulsar}
      style={[styles.segmentoBoton, { backgroundColor: activo ? color.raised : "transparent", borderRadius: medidas.controlRadius }]}
    >
      <Text style={{ color: activo ? color.ink : color.muted, fontWeight: "600", fontSize: medidas.controlFont }}>{texto}</Text>
    </Pressable>
  );
}

function Esqueletos() {
  const { color } = useTema();
  return <ActivityIndicator color={color.muted} style={{ paddingVertical: 32 }} />;
}

function Error({ alReintentar }: { alReintentar: () => void }) {
  const t = useTranslations();
  return (
    <View style={{ gap: 12 }}>
      <Vacio titulo={t("league_error_clasificacion")} />
      <Boton texto={t("system_error_reintentar")} onPress={alReintentar} />
    </View>
  );
}

const styles = StyleSheet.create({
  pagina: { padding: 20, gap: 16 },
  segmento: { flexDirection: "row", padding: 4, borderRadius: 12 },
  segmentoBoton: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center" },
  final: { flexDirection: "row", alignItems: "center", gap: 10 },
  orden: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center" },
  posicion: { width: 22, fontSize: 15, fontVariant: ["tabular-nums"] },
});
