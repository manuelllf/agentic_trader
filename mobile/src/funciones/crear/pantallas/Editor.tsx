import { useEffect, useId, useRef, useState, type ComponentRef } from "react";
import { BackHandler, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack } from "expo-router";
import Almacenamiento from "expo-sqlite/kv-store";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { BotonCabecera, colorIconoCabecera } from "@/compartido/ui/BotonCabecera";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";
import { HojaAyudaEstudio } from "../componentes/HojaAyudaEstudio";
import { usePropuesta } from "../componentes/usePropuesta";
import { BarraInferior } from "../estudio/BarraInferior";
import { BloqueBuscaEmpresa } from "../estudio/BloqueBuscaEmpresa";
import { BloqueElige } from "../estudio/BloqueElige";
import { FrenteMercado } from "@/compartido/estrategia/FrenteMercado";
import { BloqueHoyEntran } from "../estudio/BloqueHoyEntran";
import { FaseFirmar } from "../estudio/FaseFirmar";
import { ManifiestoEditable } from "../estudio/ManifiestoEditable";
import { MuroEmpresas } from "../estudio/MuroEmpresas";
import { useEstadoEstudio } from "../estudio/useEstadoEstudio";
import { HojaAnadir } from "../hojas/HojaAnadir";
import { HojaCarteraViva } from "../hojas/HojaCarteraViva";
import { HojaEmpresaEstudio } from "../hojas/HojaEmpresaEstudio";
import { HojaMuroEmpresa } from "../hojas/HojaMuroEmpresa";
import { HojaPalabras } from "../hojas/HojaPalabras";
import { HojaPrioridad } from "../hojas/HojaPrioridad";
import { HojaRegla } from "../hojas/HojaRegla";
import { tinteEscudo, vistaPreviaEstudio } from "../modelo/cartera";
import type { Estado } from "../modelo/estado";
import {
  CLAVE_GUIA_CREAR,
  estadoInicialGuia,
  finalizarGuia,
  marcarPaso,
  textoGuia,
  type EstadoGuia,
  type PasoGuia,
} from "../modelo/guia";
import type { EntradaEstudio } from "../modelo/puente";
import { PESO_PREGUNTA, cifra, type Idioma } from "../modelo/receta";
import type { Catalogo, ContenidoBorrador, EmpresaElegida, EmpresaMuro, Mercado } from "../modelo/tipos";

const IOS = Platform.OS === "ios";
const VIDRIO = IOS && isLiquidGlassAvailable();

type Props = {
  catalogo: Catalogo;
  mercado: Mercado | null;
  inicial: { revision: number; contenido: ContenidoBorrador } | null;
  entrada?: EntradaEstudio | null;
  edicion?: { id: string; estado: Estado };
  guiaActiva?: boolean;
};

/** Estudio a pantalla completa: muro de empresas, manifiesto editable, cartera y pantalla final. */
export function Editor({ catalogo, mercado, inicial, entrada, edicion, guiaActiva = false }: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const zona = useSafeAreaInsets();
  const aviso = useToast();
  const veloId = `est-velo-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const est = useEstadoEstudio({ catalogo, inicial, entrada, edicion });
  const propMas = usePropuesta(catalogo, edicion?.id);

  const [masTexto, setMasTexto] = useState("");
  const [hojaPalabras, setHojaPalabras] = useState(false);
  const [indiceRegla, setIndiceRegla] = useState<number | null>(null);
  const [hojaAnadir, setHojaAnadir] = useState(false);
  const [hojaPrioridad, setHojaPrioridad] = useState(false);
  const [hojaViva, setHojaViva] = useState(false);
  const [hojaAyuda, setHojaAyuda] = useState(false);
  const [empresaActiva, setEmpresaActiva] = useState<EmpresaElegida | undefined>(undefined);
  const [empresaMuro, setEmpresaMuro] = useState<EmpresaMuro | null>(null);
  const [guia, setGuia] = useState<EstadoGuia>(() => estadoInicialGuia(Almacenamiento.getItemSync(CLAVE_GUIA_CREAR)));

  const guardarEstadoGuia = (siguiente: EstadoGuia) => {
    setGuia(siguiente);
    Almacenamiento.setItemSync(CLAVE_GUIA_CREAR, textoGuia(siguiente));
  };

  const completarPaso = (paso: PasoGuia) => {
    if (!guiaActiva || guia.omitida) return;
    const siguiente = marcarPaso(guia, paso);
    if (siguiente !== guia) guardarEstadoGuia(siguiente);
  };

  const finalizar = () => {
    if (!guiaActiva || guia.omitida) return;
    guardarEstadoGuia(finalizarGuia(guia));
  };

  const abrirRegla = (indice: number) => {
    setIndiceRegla(indice);
    completarPaso("paso_regla");
  };

  const abrirEmpresa = (empresa: EmpresaElegida) => {
    setEmpresaActiva(empresa);
    completarPaso("paso_cartera");
  };

  const elegidas = est.previa?.elegidas ?? [];
  const cumplen = est.previa?.cumplen_reglas ?? (est.estado.reglas.length === 0 ? (mercado?.n ?? null) : null);
  const vistaPrevia = vistaPreviaEstudio({
    hayDatos: est.previa !== null,
    fallo: est.falloPrevia,
    estado: est.previa?.estado ?? null,
    cumplen: est.previa?.cumplen_reglas ?? null,
    cumplenMercado: est.estado.reglas.length === 0 ? (mercado?.n ?? null) : null,
  });
  const tienePesos = catalogo.pesos.claves
    .filter((k) => k !== PESO_PREGUNTA)
    .some((k) => (est.estado.pesos[k] ?? 0) > 0);
  const puedeContinuar = est.estado.reglas.length > 0 && elegidas.length > 0 && tienePesos;
  const faltaDeclarar = est.estado.visibilidad === "publicada" && !est.estado.declara;

  const abrirPalabras = (frase: string) => {
    if (!frase.trim()) return;
    setMasTexto(frase);
    setHojaAnadir(false);
    setHojaPalabras(true);
    propMas.proponer(frase);
  };

  const sumarPropuesta = () => {
    if (!propMas.propuesta) return;
    est.registrarNombres(propMas.propuesta.nombres);
    const nuevas = propMas.propuesta.items
      .filter((i) => i.activa && !est.estado.reglas.some((r) => r.clave === i.clave))
      .map((i) => ({ clave: i.clave, params: i.params }));
    setHojaPalabras(false);
    propMas.cancelar();
    setMasTexto("");
    if (nuevas.length === 0) {
      aviso.mostrar({ texto: t("app_crear_ya_las_tenias") });
      return;
    }
    est.cambiarReglas(
      [...est.estado.reglas, ...nuevas],
      t("app_crear_reglas_anadidas", { count: nuevas.length }),
    );
  };

  const alTocarMuro = (emp: EmpresaMuro) => {
    completarPaso("paso_cartera");
    if (emp.estado === "entra") {
      const elegida = elegidas.find((e) => e.ticker === emp.ticker);
      if (elegida) { setEmpresaActiva(elegida); return; }
    }
    setEmpresaMuro(emp);
  };

  const alPulsarIzquierda = () => {
    if (est.fase === "firmar") {
      est.setFase("texto");
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      return;
    }
    if (!est.editando && est.estado.reglas.length > 0) finalizar();
    void est.cerrar();
  };

  // El atrás de Android hace lo mismo que el botón de la cabecera: sin esto se perdía lo montado.
  useEffect(() => {
    const atras = BackHandler.addEventListener("hardwareBackPress", () => {
      alPulsarIzquierda();
      return true;
    });
    return () => atras.remove();
  });

  const iconoColor = colorIconoCabecera(color);
  const tituloCabecera = est.editando
    ? t("builder_edit_title")
    : est.fase === "firmar"
      ? t("app_crear_nombre_visibilidad")
      : t("builder_new_title");
  const mostrarCerrar = est.fase === "texto" && est.editando;
  const alturaCabecera = IOS && !VIDRIO ? 4 : zona.top + 60;

  return (
    <View style={[styles.raiz, { backgroundColor: color.bg }]}>
      {IOS ? (
        <>
          <Stack.Header
            transparent={VIDRIO}
            style={
              VIDRIO
                ? { color: color.accent, shadowColor: "transparent" }
                : { color: color.accent, backgroundColor: color.bg, shadowColor: "transparent" }
            }
          />
          <Stack.Title style={{ color: color.ink }}>{tituloCabecera}</Stack.Title>
          <Stack.Toolbar placement="left">
            <Stack.Toolbar.Button
              icon={mostrarCerrar ? "xmark" : "chevron.left"}
              tintColor={color.ink}
              disabled={est.ocupado}
              accessibilityLabel={t("app_volver")}
              onPress={alPulsarIzquierda}
            />
          </Stack.Toolbar>
          <Stack.Toolbar placement="right">
            <Stack.Toolbar.Button
              icon="info.circle"
              tintColor={color.ink}
              accessibilityLabel={t("builder_ayuda_paso_aria")}
              onPress={() => setHojaAyuda(true)}
            />
          </Stack.Toolbar>
        </>
      ) : null}
      <HaloAmbiental
        colorHex={est.editando || est.fase === "firmar" ? tinteEscudo(est.estado.escudo) : undefined}
        intenso={est.fase === "firmar"}
      />

      {est.fase === "texto" ? (
        <View style={styles.cuerpoFlex}>
          <View style={[styles.fijo, { paddingTop: alturaCabecera + 4, backgroundColor: color.bg }]}>
            <HaloAmbiental colorHex={est.editando ? tinteEscudo(est.estado.escudo) : undefined} />
            <View style={styles.cifraFila}>
              {cumplen !== null ? (
                <>
                  <Text style={[styles.cifraGrande, { color: color.ink }]}>{cifra(cumplen, idioma)}</Text>
                  <Text style={[styles.cifraTexto, { color: color.muted }]}>
                    {est.estado.reglas.length > 0
                      ? t("app_crear_cumplen_estudio", { count: cumplen })
                      : t("app_crear_en_mercado")}
                  </Text>
                </>
              ) : vistaPrevia === "error" ? (
                <Text accessibilityRole="alert" style={[styles.cifraTexto, { color: color.bad }]}>
                  {t("app_error_generico")}
                </Text>
              ) : (
                <>
                  <Esqueleto alto={42} ancho={92} />
                  <Esqueleto alto={15} ancho={130} />
                </>
              )}
            </View>
            <MuroEmpresas conocidas={est.previa?.conocidas} elegidas={elegidas} alTocar={alTocarMuro} />
            <View pointerEvents="none" style={styles.veloFijo}>
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id={veloId} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={color.bg} stopOpacity={1} />
                    <Stop offset="1" stopColor={color.bg} stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${veloId})`} />
              </Svg>
            </View>
          </View>

          <ScrollView
            ref={scrollRef}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.scrollTexto, { paddingBottom: zona.bottom + 110 }]}
          >
            <View>
              <ManifiestoEditable
                reglas={est.estado.reglas}
                catalogo={catalogo}
                nombres={est.nombres}
                alTocarRegla={abrirRegla}
                alAnadirRegla={() => setHojaAnadir(true)}
              />
            </View>

            <BloqueElige
              catalogo={catalogo}
              reglas={est.estado.reglas}
              nEmpresas={est.estado.n_empresas}
              reparto={est.estado.reparto}
              maxPorSector={est.estado.max_por_sector}
              cadaDia1={est.estado.cadaDia1}
              pesos={est.estado.pesos}
              alCambiar={(cambios) => {
                est.actualizar(cambios);
                completarPaso("paso_elige");
              }}
              alAjustarPrioridad={() => setHojaPrioridad(true)}
            />

            <View style={{ opacity: est.cargandoPrevia ? 0.65 : 1 }}>
              <BloqueHoyEntran
                previa={est.previa}
                fallo={est.falloPrevia}
                nEmpresas={est.estado.n_empresas}
                sectores={catalogo.sectores}
                excluidas={est.estado.excluidas}
                nombres={est.nombres}
                alAbrirEmpresa={abrirEmpresa}
                alExcluir={est.excluirEmpresa}
                alRecuperar={est.recuperarEmpresa}
              />

              {elegidas.length > 0 ? (
                <FrenteMercado perfil={est.previa?.perfil} sectores={catalogo.sectores} />
              ) : null}
            </View>

            <BloqueBuscaEmpresa receta={est.recetaActual} elegidas={elegidas} />

            {est.errorGuardado ? <Text accessibilityRole="alert" style={[styles.err, { color: color.bad }]}>{est.errorGuardado}</Text> : null}
            {est.error ? <Text accessibilityRole="alert" style={[styles.err, { color: color.bad }]}>{est.error}</Text> : null}
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.scrollFirmar, { paddingTop: alturaCabecera + 8, paddingBottom: zona.bottom + 110 }]}
        >
          <FaseFirmar
            estado={est.estado}
            catalogo={catalogo}
            previa={est.previa}
            nombres={est.nombres}
            errorNombre={est.errorNombre}
            alCambiar={est.actualizar}
            alLimpiarErrorNombre={() => est.setErrorNombre(false)}
          />
          {est.errorGuardado ? <Text accessibilityRole="alert" style={[styles.err, { color: color.bad }]}>{est.errorGuardado}</Text> : null}
          {est.error ? <Text accessibilityRole="alert" style={[styles.err, { color: color.bad }]}>{est.error}</Text> : null}
        </ScrollView>
      )}

      {/* Cabecera flotante en Android (en iOS es la UINavigationBar nativa de Stack). */}
      {!IOS ? (
        <View pointerEvents="box-none" style={[styles.cab, { height: alturaCabecera, paddingTop: zona.top + 8 }]}>
          <View style={styles.cabFila} pointerEvents="box-none">
            <BotonCabecera etiqueta={t("app_volver")} alPulsar={alPulsarIzquierda} deshabilitado={est.ocupado}>
              <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={iconoColor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                {mostrarCerrar ? (
                  <Path d="M6 6l12 12M18 6 6 18" />
                ) : (
                  <Path d="M19 12H5M11 6l-6 6 6 6" />
                )}
              </Svg>
            </BotonCabecera>
            <View pointerEvents="none" style={styles.cabCentro}>
              <Text accessibilityRole="header" numberOfLines={1} style={[styles.cabTitulo, { color: color.ink }]}>
                {tituloCabecera}
              </Text>
            </View>
            <BotonCabecera etiqueta={t("builder_ayuda_paso_aria")} alPulsar={() => setHojaAyuda(true)}>
              <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={iconoColor} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
                <Circle cx={12} cy={12} r={9.5} />
                <Path d="M12 11v5" />
                <Circle cx={12} cy={8} r={0.6} fill={iconoColor} />
              </Svg>
            </BotonCabecera>
          </View>
        </View>
      ) : null}

      <BarraInferior
        entran={elegidas.length}
        cumplen={cumplen}
        fallo={vistaPrevia === "error"}
        textoBoton={
          est.fase === "texto"
            ? vistaPrevia === "error"
              ? t("account_reintentar")
              : t(puedeContinuar || est.estado.reglas.length > 0 ? "app_crear_continuar" : "app_crear_anade_una_regla")
            : est.ocupado
              ? t("builder_saving")
              : t(est.editando ? "app_crear_guardar" : "app_crear_apuntarla")
        }
        deshabilitado={
          est.fase === "texto"
            ? vistaPrevia !== "error" && !puedeContinuar
            : est.ocupado || faltaDeclarar
        }
        alAbrirCartera={() => {
          completarPaso("paso_cartera");
          setHojaViva(true);
        }}
        alPulsarBoton={() => {
          if (est.fase === "texto" && vistaPrevia === "error") {
            est.reintentarPrevia();
            return;
          }
          if (est.fase === "texto") {
            est.setFase("firmar");
            scrollRef.current?.scrollTo({ y: 0, animated: false });
          } else {
            if (!est.editando && est.estado.nombre.trim()) finalizar();
            void (est.editando ? est.guardarEdicion() : est.apuntarse());
          }
        }}
      />

      <HojaRegla
        catalogo={catalogo}
        mercado={mercado}
        previa={est.previa}
        reglas={est.estado.reglas}
        indice={indiceRegla}
        nombres={est.nombres}
        alCerrar={() => setIndiceRegla(null)}
        alCambiarReglas={est.cambiarReglas}
      />
      <HojaAnadir
        visible={hojaAnadir}
        catalogo={catalogo}
        mercado={mercado}
        reglas={est.estado.reglas}
        alCerrar={() => setHojaAnadir(false)}
        alAnadir={(reglaDef, idxNuevo) => {
          setHojaAnadir(false);
          const tieneAjuste = reglaDef.parametros.length > 0 || reglaDef.forma === "lista" || reglaDef.forma === "empresas";
          if (tieneAjuste) setTimeout(() => abrirRegla(idxNuevo), 50);
        }}
        alCambiarReglas={est.cambiarReglas}
        alUsarPalabras={abrirPalabras}
        quedan={propMas.quedan}
        enEstrategia={est.editando}
      />
      <HojaPrioridad
        visible={hojaPrioridad}
        catalogo={catalogo}
        pesos={est.estado.pesos}
        alCambiar={(pesos) => {
          est.actualizar({ pesos });
          completarPaso("paso_elige");
        }}
        alCerrar={() => setHojaPrioridad(false)}
      />
      <HojaCarteraViva
        visible={hojaViva}
        previa={est.previa}
        sectores={catalogo.sectores}
        nEmpresas={est.estado.n_empresas}
        alAbrirEmpresa={abrirEmpresa}
        alCerrar={() => setHojaViva(false)}
      />
      <HojaEmpresaEstudio
        empresa={empresaActiva}
        sectores={catalogo.sectores}
        alCambiar={est.excluirEmpresa}
        alCerrar={() => setEmpresaActiva(undefined)}
      />
      <HojaMuroEmpresa
        empresa={empresaMuro}
        receta={est.recetaActual}
        excluida={empresaMuro ? est.estado.excluidas.includes(empresaMuro.ticker) : false}
        alRecuperar={est.recuperarEmpresa}
        alCerrar={() => setEmpresaMuro(null)}
      />
      <HojaPalabras
        visible={hojaPalabras}
        frase={masTexto}
        catalogo={catalogo}
        pensando={propMas.pensando}
        propuesta={propMas.propuesta}
        error={propMas.error}
        alAlternar={propMas.alternar}
        alSumar={sumarPropuesta}
        alCerrar={() => {
          setHojaPalabras(false);
          propMas.cancelar();
        }}
      />
      <HojaAyudaEstudio visible={hojaAyuda} alCerrar={() => setHojaAyuda(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  cuerpoFlex: { flex: 1 },
  cab: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 20 },
  cabFila: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14 },
  cabCentro: { position: "absolute", left: 76, right: 76, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  cabTitulo: { fontSize: 17, fontWeight: "600" },
  fijo: { paddingHorizontal: 16, paddingBottom: 6, zIndex: 6, position: "relative" },
  veloFijo: { position: "absolute", left: 0, right: 0, bottom: -18, height: 18 },
  cifraFila: { flexDirection: "row", alignItems: "baseline", gap: 9 },
  cifraGrande: { fontSize: 40, lineHeight: 42, fontWeight: "700", letterSpacing: -1.2, fontVariant: ["tabular-nums"] },
  cifraTexto: { fontSize: 15 },
  scrollTexto: { paddingHorizontal: 16, paddingTop: 18 },
  scrollFirmar: { paddingHorizontal: 16 },
  err: { fontSize: 15, marginTop: 14 },
});
