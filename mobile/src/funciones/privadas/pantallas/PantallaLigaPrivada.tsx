import { useState } from "react";
import { ActivityIndicator, Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { useAvisosSinLeer } from "@/compartido/liga/datos";
import { Boton } from "@/compartido/ui/Boton";
import { Campana } from "@/compartido/ui/Campana";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Escudo } from "@/compartido/ui/Escudo";
import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { CabeceraLista, FilaRanking } from "@/compartido/ui/FilaRanking";
import { Hoja } from "@/compartido/ui/Hoja";
import { HojaAcciones, type AccionHoja } from "@/compartido/ui/HojaAcciones";
import { Lista } from "@/compartido/ui/Lista";
import { Pie } from "@/compartido/ui/Pie";
import type { Tono } from "@/compartido/ui/Pildora";
import { Segmento } from "@/compartido/ui/Segmento";
import { Sparkline } from "@/compartido/ui/Sparkline";
import { Vacio } from "@/compartido/ui/Vacio";
import { useLiga, useRotarCodigo, useSalirLiga } from "../consultas/ligas";
import {
  MODOS, ordenSemana, ordenTabla, puedeVerse, sinResultado, valorDe,
  type Miembro, type Modo, type Panel,
} from "../modelo/ranking";

const TONO: Record<"up" | "dn" | "fl", Tono> = { up: "bien", dn: "mal", fl: "neutro" };
const ETIQUETA_MODO: Record<Modo, string> = { vs: "league_modo_vs", rent: "league_orden_rentabilidad", pts: "league_modo_puntos" };

/** Liga privada (pantalla 28): el grupo, sus resultados y la invitación si la organizas tú. */
export function PantallaLigaPrivada({ id }: { id: string }) {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const sesion = useSesion();
  const { color, medidas } = useTema();
  const aviso = useToast();
  const dentro = sesion.estado === "dentro";
  const liga = useLiga(id, dentro);
  const sinLeer = useAvisosSinLeer(dentro);
  const rotar = useRotarCodigo();
  const salir = useSalirLiga();

  const [panel, setPanel] = useState<Panel>("semana");
  const [modo, setModo] = useState<Modo>("vs");
  const [hojaModo, setHojaModo] = useState(false);
  const [hojaInvitar, setHojaInvitar] = useState(false);
  const [hojaCodigo, setHojaCodigo] = useState(false);
  const [hojaSalir, setHojaSalir] = useState(false);

  const detalle = liga.data;
  const miembros = (detalle?.miembros ?? []) as unknown as Miembro[];
  const modoActivo: Modo = MODOS[panel].includes(modo) ? modo : "vs";
  const filas = panel === "semana" ? ordenSemana(miembros) : ordenTabla(miembros);
  const pendientes = sinResultado(miembros, panel);
  const sp = detalle?.sp500_mes != null ? Number(detalle.sp500_mes) : null;

  const fallo = (error: Error) => aviso.mostrar({ texto: error.message });
  const tituloPagina = detalle?.nombre ?? t("common_privadas");
  const derechaPagina = <Campana sinLeer={sinLeer.data ?? 0} alPulsar={() => router.push("/avisos")} />;

  const acciones: AccionHoja[] = MODOS[panel].map((m) => ({ texto: t(ETIQUETA_MODO[m]), onPress: () => setModo(m) }));

  let pie: string | null = null;
  if (detalle) {
    const fechaDatos = detalle.datos_hasta ? new Date(detalle.datos_hasta).toLocaleDateString(locale, { day: "numeric", month: "long" }) : null;
    pie = detalle.en_vivo ? t("app_privadas_pie_vivo") : t("app_privadas_pie_cierres");
    if (fechaDatos) pie = `${pie} · ${fechaDatos}`;
  }

  if (!dentro || liga.isPending) {
    return (
      <PaginaDetalle titulo={tituloPagina} derecha={derechaPagina}>
        {dentro ? <ActivityIndicator color={color.muted} style={{ paddingVertical: 32 }} /> : <Vacio titulo={t("app_privadas_sin_sesion_t")} texto={t("app_privadas_sin_sesion_d")} />}
      </PaginaDetalle>
    );
  }

  if (liga.isError || !detalle) {
    return (
      <PaginaDetalle titulo={tituloPagina} derecha={derechaPagina}>
        <Vacio titulo={t("app_privadas_error_liga")} texto={t("app_privadas_reintentar_d")} />
        <Boton texto={t("system_error_reintentar")} onPress={() => liga.refetch()} />
      </PaginaDetalle>
    );
  }

  const etiquetaCabecera = panel === "semana"
    ? (detalle.jornada_numero
      ? t("league_jornada_de", { round: detalle.jornada_numero, total: detalle.jornada_total ?? detalle.jornada_numero })
      : t("league_este_mes"))
    : t("league_lista_temporada");

  return (
    <>
      <PaginaDetalle titulo={tituloPagina} derecha={derechaPagina}>
        <Segmento
          opciones={[{ valor: "semana", texto: t("league_este_mes") }, { valor: "tabla", texto: t("league_clasificacion") }]}
          valor={panel}
          alElegir={setPanel}
        />

        {filas.length > 0 && (
          <View>
            <CabeceraLista
              izquierda={`${etiquetaCabecera}${sp !== null ? ` · S&P ${porcentaje(sp, 1, locale)}` : ""}`}
              derecha={t(ETIQUETA_MODO[modoActivo])}
              alPulsarDerecha={() => setHojaModo(true)}
            />
            {filas.map((m, indice) => {
              const estrategia = m.estrategia;
              const visible = puedeVerse(m);
              const valor = valorDe(m, panel, modoActivo);
              const numero = valor.numero;
              const clase = numero === null ? "fl" : claseSigno(numero);
              const texto = modoActivo === "pts" ? String(valor.puntos ?? 0)
                : modoActivo === "rent" ? porcentaje(Number(valor.porcentaje ?? 0), 1, locale)
                : numero === null ? "—" : signo(numero, 1, locale);
              const sub = [m.es_yo ? t("app_privadas_tu") : m.alias, visible ? null : t("app_privadas_estrategia_privada")]
                .filter(Boolean).join(" · ");
              return (
                <FilaRanking
                  key={m.alias}
                  primera={indice === 0}
                  tuya={m.es_yo}
                  posicion={indice + 1}
                  escudo={<Escudo nombre={estrategia.nombre} valor={escudoDeApi(estrategia.escudo)} baldosa tamano={32} />}
                  nombre={estrategia.nombre}
                  subtitulo={sub}
                  grafica={<Sparkline valores={panel === "semana" ? m.serie_semana : m.serie_temporada} ancho={58} alto={28} tono={TONO[clase]} />}
                  pildora={{ texto, tono: TONO[clase] }}
                  alPulsarPildora={() => {
                    const lista = MODOS[panel];
                    setModo(lista[(lista.indexOf(modoActivo) + 1) % lista.length] ?? "vs");
                  }}
                  alPulsar={visible ? () => router.push(`/ficha/${estrategia.id}?desde=privadas`) : undefined}
                />
              );
            })}
          </View>
        )}

        {pendientes.length > 0 && (
          <View style={{ gap: 8 }}>
            <View style={styles.cabeceraLista}>
              <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("app_privadas_sin_resultado")}</Text>
              <Text style={{ color: color.muted, fontSize: medidas.infoSize, fontVariant: ["tabular-nums"] }}>{pendientes.length}</Text>
            </View>
            <Lista>
              {pendientes.map((m) => (
                <Fila
                  key={m.alias}
                  titulo={m.alias + (m.es_yo ? ` · ${t("app_privadas_tu")}` : "")}
                  subtitulo={m.es_yo && !m.estrategia
                    ? t("app_privadas_crear_estrategia_nota")
                    : m.estrategia ? t("app_privadas_esperando_cierre") : t("app_privadas_miembro_nota")}
                  final={m.es_yo && !m.estrategia
                    ? <Pressable accessibilityRole="button" onPress={() => router.push("/(pestanas)/crear")} hitSlop={8}>
                        <Text style={{ color: color.accent, fontSize: 15, fontWeight: "600" }}>{t("app_privadas_crear_estrategia")}</Text>
                      </Pressable>
                    : undefined}
                />
              ))}
            </Lista>
          </View>
        )}

        {/* Acciones de la liga en un grupo (maqueta): Invitar en acento con el código, Miembros con su número. */}
        <View style={{ marginTop: 12 }}>
          <Lista>
            {detalle.es_dueno && (
              <Fila
                titulo={t("app_privadas_invitar")}
                tinta={color.accent}
                alPulsar={() => setHojaInvitar(true)}
                final={<View style={styles.final}>{detalle.codigo ? <Text style={[styles.valor, { color: color.muted }]}>{detalle.codigo}</Text> : null}<Chevron /></View>}
              />
            )}
            <Fila
              titulo={t("app_privadas_miembros")}
              alPulsar={() => router.push({ pathname: "/privadas-hojas/miembros", params: { id } })}
              final={<View style={styles.final}><Text style={[styles.valor, { color: color.muted }]}>{detalle.n_miembros}</Text><Chevron /></View>}
            />
            <Fila titulo={t("app_privadas_metodo")} alPulsar={() => router.push("/privadas-hojas/como-compara")} final={<Chevron />} />
          </Lista>
          {pie ? <Pie>{pie}</Pie> : null}
        </View>

        {!detalle.es_dueno && (
          <Pressable
            accessibilityRole="button"
            onPress={() => setHojaSalir(true)}
            style={({ pressed }) => [styles.salir, { backgroundColor: pressed ? color.surface2 : color.surface }]}
          >
            <Text style={{ color: color.bad, fontSize: 17 }}>{t("app_privadas_salir")}</Text>
          </Pressable>
        )}
      </PaginaDetalle>

      <HojaAcciones visible={hojaModo} titulo={t("app_privadas_ordenar")} acciones={acciones} onCerrar={() => setHojaModo(false)} />
      {detalle.es_dueno && (
        <Hoja visible={hojaInvitar} titulo={t("app_privadas_invitar")} onCerrar={() => setHojaInvitar(false)}>
          <View style={{ gap: 14 }}>
            {detalle.codigo ? (
              <Text
                selectable
                style={[styles.codigoGrande, { color: color.ink, backgroundColor: color.surface, borderRadius: medidas.controlRadius }]}
              >
                {detalle.codigo}
              </Text>
            ) : null}
            <Boton
              texto={t("app_privadas_codigo_compartir")}
              onPress={() => {
                if (detalle.codigo) {
                  void Share.share({ message: t("app_privadas_compartir", { nombre: detalle.nombre, codigo: detalle.codigo }) });
                }
              }}
            />
            <Boton
              secundario
              texto={t("app_privadas_codigo_cambiar")}
              onPress={() => {
                setHojaInvitar(false);
                setTimeout(() => setHojaCodigo(true), 0);
              }}
            />
          </View>
        </Hoja>
      )}
      <HojaAcciones
        visible={hojaCodigo}
        titulo={t("app_privadas_codigo_cambiar_t")}
        descripcion={t("app_privadas_codigo_cambiar_d")}
        acciones={[{
          texto: t("app_privadas_codigo_nuevo"),
          destructiva: true,
          onPress: () => rotar.mutate(id, { onError: fallo }),
        }]}
        onCerrar={() => setHojaCodigo(false)}
      />
      <HojaAcciones
        visible={hojaSalir}
        titulo={t("app_privadas_salir_titulo", { nombre: detalle.nombre })}
        descripcion={t("app_privadas_salir_d")}
        acciones={[{
          texto: t("app_privadas_salir_si"),
          destructiva: true,
          onPress: () => salir.mutate(id, { onSuccess: () => router.back(), onError: fallo }),
        }]}
        onCerrar={() => setHojaSalir(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  cabeceraLista: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  final: { flexDirection: "row", alignItems: "center", gap: 8 },
  valor: { fontSize: 17, fontVariant: ["tabular-nums"] },
  codigoGrande: { padding: 16, fontSize: 24, fontWeight: "700", letterSpacing: 3, textAlign: "center", fontVariant: ["tabular-nums"] },
  salir: { minHeight: 50, borderRadius: Platform.OS === "android" ? 16 : 10, alignItems: "center", justifyContent: "center" },
});
