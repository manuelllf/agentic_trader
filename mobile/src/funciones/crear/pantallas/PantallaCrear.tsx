import { useMemo, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import Almacenamiento from "expo-sqlite/kv-store";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { useAvisosSinLeer } from "@/compartido/liga/datos";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import type { AccionCabecera } from "@/compartido/ui/accionCabecera";
import { Boton } from "@/compartido/ui/Boton";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { PaginaNivel } from "@/compartido/ui/PaginaNivel";
import { Vacio } from "@/compartido/ui/Vacio";
import { CajaPalabras } from "../componentes/CajaPalabras";
import { FraseMarcada } from "../componentes/FraseMarcada";
import { HojaAyudaEstudio } from "../componentes/HojaAyudaEstudio";
import { HojaEstilo } from "../componentes/HojaEstilo";
import { ListaPropuesta } from "../componentes/ListaPropuesta";
import { PasosComprobacion } from "../componentes/PasosComprobacion";
import { usePropuesta } from "../componentes/usePropuesta";
import { useBorrador, useCatalogo, useMercado, usePrevia, useTieneEstrategias } from "../consultas/crear";
import { ajustarNEmpresas } from "../modelo/cartera";
import {
  CLAVE_GUIA_CREAR,
  estadoInicialGuia,
  marcarPaso,
  textoGuia,
  type EstadoGuia,
  type PasoGuia,
} from "../modelo/guia";
import { establecerEntradaEstudio } from "../modelo/puente";
import { PESO_PREGUNTA, cifra, pesosIniciales, type Idioma } from "../modelo/receta";
import type { EstiloCatalogo, Receta } from "../modelo/tipos";

/** Agrupa los estilos en filas de dos; el último impar ocupa una fila completa. */
function filasEstilos(estilos: EstiloCatalogo[]): EstiloCatalogo[][] {
  const filas: EstiloCatalogo[][] = [];
  for (let i = 0; i < estilos.length; i += 2) filas.push(estilos.slice(i, i + 2));
  return filas;
}

/** Pestaña Crear (maqueta vCrear): escribe qué empresas buscas, estilos en rejilla o empezar desde cero. */
export function PantallaCrear() {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const params = useLocalSearchParams<{ idea?: string }>();
  const sesion = useSesion();
  const { color } = useTema();
  const { height } = useWindowDimensions();
  const zona = useSafeAreaInsets();
  const dentro = sesion.estado === "dentro";
  // Alto visible que deja PaginaNivel para el inicio: ventana menos su cabecera y sus rellenos.
  const altoInicio = Platform.OS === "ios"
    ? Math.max(0, height - (zona.top + 44) - zona.bottom - 90)
    : Math.max(0, height - zona.top - zona.bottom - 228);

  const catalogo = useCatalogo();
  const mercado = useMercado(dentro);
  const borrador = useBorrador(dentro);
  const tieneEstrategias = useTieneEstrategias(dentro);
  const sinLeer = useAvisosSinLeer(dentro);

  const [ideaEditada, setIdeaEditada] = useState<string | null>(null);
  const [estiloAbierto, setEstiloAbierto] = useState<string | null>(null);
  const [verAyuda, setVerAyuda] = useState(false);
  const [guia, setGuia] = useState<EstadoGuia>(() => estadoInicialGuia(Almacenamiento.getItemSync(CLAVE_GUIA_CREAR)));
  const guiaActiva = tieneEstrategias.data === false && !guia.omitida;

  const guardarEstadoGuia = (siguiente: EstadoGuia) => {
    setGuia(siguiente);
    Almacenamiento.setItemSync(CLAVE_GUIA_CREAR, textoGuia(siguiente));
  };

  const completarPaso = (paso: PasoGuia) => {
    if (!guiaActiva) return;
    const siguiente = marcarPaso(guia, paso);
    if (siguiente !== guia) guardarEstadoGuia(siguiente);
  };

  const { propuesta, pensando, quedan, error, proponer, cancelar, alternar, limpiarError } = usePropuesta(catalogo.data);

  // Si llega idea por parámetro (p. ej. «Seguir escribiendo» desde Mías) o hay borrador «nueva», la precarga.
  const ideaBase = typeof params.idea === "string" && params.idea.trim()
    ? params.idea
    : (borrador.data?.contenido.idea ?? "");
  const idea = ideaEditada ?? ideaBase;
  const setIdea = (valor: string) => setIdeaEditada(valor);

  const activas = useMemo(
    () => (propuesta ? propuesta.items.filter((i) => i.activa) : []),
    [propuesta],
  );

  // Recuento real al marcar o desmarcar reglas propuestas.
  const recetaPrevia: Receta | null = useMemo(() => {
    if (!catalogo.data || !propuesta) return null;
    return {
      reglas: activas.map((a) => ({ clave: a.clave, params: a.params })),
      excluidas: [],
      pesos: pesosIniciales(catalogo.data),
      n_empresas: catalogo.data.n_empresas.includes(5) ? 5 : (catalogo.data.n_empresas[0] ?? 5),
      reparto: catalogo.data.repartos[0] ?? "igual",
      max_por_sector: 0,
      idea: idea.trim() || null,
    };
  }, [catalogo.data, propuesta, activas, idea]);

  const previa = usePrevia(recetaPrevia, !!recetaPrevia && activas.length > 0, false);
  const cumplenHoy = activas.length === 0
    ? (mercado.data?.n ?? null)
    : (previa.data?.cumplen_reglas ?? propuesta?.cumplen ?? null);

  const abrirEstudioConPropuesta = () => {
    if (!catalogo.data || activas.length === 0) return;
    completarPaso("paso_ejemplo");
    const reglas = activas.map((a) => ({ clave: a.clave, params: a.params }));
    const nBase = catalogo.data.n_empresas.includes(5) ? 5 : (catalogo.data.n_empresas[0] ?? 5);
    establecerEntradaEstudio({
      idea: idea.trim(),
      reglas,
      n_empresas: ajustarNEmpresas(nBase, reglas, catalogo.data.reglas),
      nombres: propuesta?.nombres,
    });
    cancelar();
    setIdea("");
    router.push("/estudio" as Href);
  };

  const abrirEstudioConEstilo = (estilo: EstiloCatalogo) => {
    if (!catalogo.data) return;
    completarPaso("paso_ejemplo");
    establecerEntradaEstudio({
      idea: "",
      reglas: estilo.reglas,
      pesos: { ...pesosIniciales(catalogo.data), ...estilo.pesos, [PESO_PREGUNTA]: 0 },
      n_empresas: estilo.n_empresas,
      reparto: estilo.reparto,
      max_por_sector: estilo.max_por_sector,
    });
    router.push("/estudio" as Href);
  };

  const abrirEstudioDeCero = () => {
    completarPaso("paso_ejemplo");
    establecerEntradaEstudio({ idea: "", reglas: [], desdeCero: true });
    router.push("/estudio" as Href);
  };

  const nSinLeer = sinLeer.data ?? 0;
  const accionesDerecha: AccionCabecera[] | undefined = dentro
    ? [
        {
          clave: "ayuda",
          etiqueta: t("builder_ayuda_paso_aria"),
          sf: "info.circle",
          onPress: () => setVerAyuda(true),
          icono: (tinta) => (
            <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={tinta} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
              <Circle cx={12} cy={12} r={9.5} />
              <Path d="M12 11v5" />
              <Circle cx={12} cy={8} r={0.6} fill={tinta} />
            </Svg>
          ),
        },
        {
          clave: "avisos",
          etiqueta: nSinLeer > 0 ? t("app_avisos_sin_leer", { count: nSinLeer }) : t("app_avisos"),
          sf: "bell",
          aviso: nSinLeer > 0,
          onPress: () => router.push("/avisos"),
          icono: (tinta) => (
            <Svg width={24} height={24} viewBox="0 0 24 24">
              <Path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" fill="none" stroke={tinta} strokeWidth={1.8} strokeLinejoin="round" />
              <Path d="M10 20a2 2 0 0 0 4 0" fill="none" stroke={tinta} strokeWidth={1.8} strokeLinecap="round" />
            </Svg>
          ),
        },
      ]
    : undefined;

  if (sesion.estado === "cargando") return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;

  if (!dentro) {
    return (
      <PaginaNivel titulo={t("builder_new_title")}>
        <Vacio titulo={t("app_crear_sin_sesion_t")} texto={t("app_crear_sin_sesion_d")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
      </PaginaNivel>
    );
  }

  // El mercado lo calcula el servidor y es lo más lento: la pantalla sale sin él y lo recibe después.
  if (catalogo.isPending) {
    return (
      <PaginaNivel titulo={t("builder_new_title")} acciones={accionesDerecha}>
        <ActivityIndicator color={color.muted} style={{ paddingVertical: 32 }} />
      </PaginaNivel>
    );
  }

  if (catalogo.isError || !catalogo.data) {
    return (
      <PaginaNivel titulo={t("builder_new_title")} acciones={accionesDerecha}>
        <Vacio titulo={t("builder_catalog_error")} />
        <Boton texto={t("builder_retry")} onPress={() => catalogo.refetch()} />
      </PaginaNivel>
    );
  }

  const elegido = catalogo.data.estilos.find((e) => e.clave === estiloAbierto);
  const placeholderIdea = tieneEstrategias.data === false ? t("app_crear_ejemplo_texto") : t("app_crear_placeholder");

  return (
    <PaginaNivel titulo={t("builder_new_title")} acciones={accionesDerecha}>
      <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
        {t("app_crear_que_buscas")}
      </Text>

      {pensando ? (
        <View style={styles.bloque}>
          <FraseMarcada frase={idea} />
          <Pressable accessibilityRole="button" onPress={cancelar} style={styles.enlace}>
            <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("app_crear_cancelar")}</Text>
          </Pressable>
          <PasosComprobacion pasos={pensando.pasos} indiceActivo={pensando.indice} itemsVisibles={pensando.visibles} />
        </View>
      ) : propuesta ? (
        <View style={styles.bloque}>
          <FraseMarcada
            frase={idea}
            fragmentos={propuesta.items.filter((i) => i.activa).map((i) => i.fragmento)}
          />
          <Pressable accessibilityRole="button" onPress={cancelar} style={styles.enlace}>
            <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("app_crear_cambiar_frase")}</Text>
          </Pressable>

          <Text accessibilityRole="header" style={[styles.h2, { color: color.ink, marginTop: 6 }]}>
            {t(propuesta.items.length > 0 ? "app_crear_te_proponemos" : "app_crear_sin_reglas_propuestas")}
          </Text>

          <ListaPropuesta
            items={propuesta.items}
            sinAplicar={propuesta.sinAplicar}
            catalogo={catalogo.data}
            alAlternar={alternar}
          />

          {propuesta.items.length > 0 ? (
            <View style={{ gap: 10, marginTop: 6 }}>
              {activas.length > 0 && cumplenHoy === 0 ? (
                <Text style={[styles.sub, { color: color.muted }]}>
                  <Text style={{ color: color.ink, fontWeight: "700" }}>{t("app_crear_ninguna_todo")} </Text>
                  {t("app_crear_desmarca_una")}
                </Text>
              ) : cumplenHoy !== null ? (
                <Text style={[styles.sub, { color: color.muted }]}>
                  <Text style={{ color: color.ink, fontSize: 20, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
                    {cifra(cumplenHoy, idioma)}{" "}
                  </Text>
                  {t("app_crear_cumplen_hoy", { count: cumplenHoy })}
                </Text>
              ) : null}

              <Boton
                pastilla
                texto={activas.length === 0 ? t("app_crear_elige_una") : t("app_crear_usar_reglas", { count: activas.length })}
                deshabilitado={activas.length === 0}
                onPress={abrirEstudioConPropuesta}
              />
            </View>
          ) : (
            <View style={{ marginTop: 8 }}>
              <Boton pastilla texto={t("app_crear_probar_otra")} onPress={cancelar} />
            </View>
          )}
        </View>
      ) : (
        <View style={[styles.inicio, { minHeight: altoInicio }]}>
          <View style={styles.cajaBloque}>
            <CajaPalabras
              compacta
              crece
              valor={idea}
              alCambiar={(v) => {
                setIdea(v);
                limpiarError();
              }}
              placeholder={placeholderIdea}
              textoBoton={t("app_crear_proponer")}
              alEnviar={() => proponer(idea)}
              quedan={quedan}
            />
          </View>

          {error ? <Mensaje texto={error} /> : null}

          <View style={styles.seccionCab}>
            <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
              {t("app_crear_o_estilo")}
            </Text>
            <Text style={[styles.mini, { color: color.muted }]}>{t("app_crear_pasan_hoy")}</Text>
          </View>

          <View style={styles.rejilla}>
            {filasEstilos(catalogo.data.estilos).map((fila, indice) => (
              <View key={indice} style={styles.filaEstilos}>
                {fila.map((e) => {
                  const n = mercado.data?.estilos[e.clave]?.pasan;
                  const ancha = fila.length === 1;
                  return (
                    <Pressable
                      key={e.clave}
                      accessibilityRole="button"
                      onPress={() => setEstiloAbierto(e.clave)}
                      style={({ pressed }) => [
                        styles.tarjetaEstilo,
                        ancha && styles.tarjetaAncha,
                        { backgroundColor: color.surface, opacity: pressed ? 0.72 : 1 },
                      ]}
                    >
                      <Text numberOfLines={2} style={[styles.estiloTitulo, { color: color.ink }]}>
                        {t(`builder_style_${e.clave}_titulo`)}
                      </Text>
                      <Text numberOfLines={ancha ? 1 : undefined} style={[styles.estiloNumero, { color: color.muted }]}>
                        {n !== undefined ? cifra(n, idioma) : ""}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={abrirEstudioDeCero}
            style={({ pressed }) => [styles.enlace, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("app_crear_desde_cero")}</Text>
          </Pressable>
        </View>
      )}

      <HojaEstilo
        estilo={elegido}
        catalogo={catalogo.data}
        mercado={mercado.data ?? null}
        alEmpezar={abrirEstudioConEstilo}
        alCerrar={() => setEstiloAbierto(null)}
      />
      <HojaAyudaEstudio visible={verAyuda} alCerrar={() => setVerAyuda(false)} />
    </PaginaNivel>
  );
}

const styles = StyleSheet.create({
  titulo: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5 },
  bloque: { gap: 12 },
  inicio: { gap: 6 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
  sub: { fontSize: 15, lineHeight: 21 },
  mini: { fontSize: 13, lineHeight: 18 },
  enlace: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
  seccionCab: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginTop: 2 },
  cajaBloque: { flexGrow: 1 },
  rejilla: { gap: 8 },
  filaEstilos: { flexDirection: "row", gap: 8 },
  tarjetaEstilo: { flexBasis: "45%", flexGrow: 1, gap: 6, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10 },
  tarjetaAncha: {
    flexBasis: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    minHeight: 64, paddingHorizontal: 16, gap: 12,
  },
  estiloTitulo: { fontSize: 16, lineHeight: 20, fontWeight: "600", flexShrink: 1 },
  estiloNumero: { fontSize: 16, lineHeight: 20, fontVariant: ["tabular-nums"], flexShrink: 0 },
});
