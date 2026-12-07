import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocale, useTranslations } from "use-intl";
import { useAvisosSinLeer } from "@/compartido/liga/datos";
import { useApuntar, useCrearEstrategia, useEditarEstrategia, useGuardarReceta, usePatchEstrategia, useVincularBorrador, type CambiosEstrategia } from "@/compartido/liga/estrategias";
import { useTema } from "@/compartido/tema/useTema";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { hapticaError, hapticaExito } from "@/compartido/ui/haptica";
import { BotonCabecera } from "@/compartido/ui/BotonCabecera";
import { Campana } from "@/compartido/ui/Campana";
import { PaginaNivel } from "@/compartido/ui/PaginaNivel";
import Svg, { Circle, Path } from "react-native-svg";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { ALTURA_BARRA_ANDROID } from "@/compartido/ui/BarraAndroid";
import { Hoja } from "@/compartido/ui/Hoja";
import { Segmento } from "@/compartido/ui/Segmento";
import { PESO_PREGUNTA, cifra, escudoParaApi, type Idioma } from "../modelo/receta";
import { contenidoDe, estadoDesde, estadoInicial, recetaDe, type Estado } from "../modelo/estado";
import type { Catalogo, ContenidoBorrador, Mercado, PreviewSeleccion, Receta } from "../modelo/tipos";
import { useGuardarBorrador, usePrevia } from "../consultas/crear";
import { PasoIdea } from "../pasos/PasoIdea";
import { PasoReglas } from "../pasos/PasoReglas";
import { PasoCriterios } from "../pasos/PasoCriterios";
import { PasoCartera } from "../pasos/PasoCartera";
import { PasoRevisar } from "../pasos/PasoRevisar";
import { CarteraViva } from "../pasos/CarteraViva";
import { HojaAyudaPaso } from "../pasos/HojaAyudaPaso";

const ETAPAS = ["builder_step_idea", "builder_step_rules", "builder_step_criteria", "builder_step_portfolio", "builder_step_review"] as const;
const PREGUNTAS = ["builder_question_idea", "builder_question_rules", "builder_question_criteria", "builder_question_portfolio", "builder_question_review"] as const;
const ULTIMO_PASO = ETAPAS.length - 1;
const ESPERA_GUARDADO = 1200;
const ESPERA_PREVIA = 400;
const PILA_DESHACER = 20;

/** El editor de Crear (y de Editar): los cinco pasos, la cartera en vivo y el guardado del borrador. */
export function Editor({ catalogo, mercado, inicial, edicion, alTerminar }: {
  catalogo: Catalogo;
  mercado: Mercado | null;
  inicial: { revision: number; contenido: ContenidoBorrador } | null;
  // Editar: la estrategia existente. No usa el borrador de Crear; guarda con «Guardar».
  edicion?: { id: string; estado: Estado };
  alTerminar?: () => void;
}) {
  const editando = edicion !== undefined;
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const aviso = useToast();
  const cliente = useQueryClient();
  const { color } = useTema();
  const zona = useSafeAreaInsets();
  const sinLeer = useAvisosSinLeer(true);
  const [avisosPreguntados] = usePreferencia<"si" | "no">("avisos.preguntado", "no", ["si", "no"]);

  const [estado, setEstado] = useState<Estado>(() => {
    if (edicion) return edicion.estado;
    return inicial ? estadoDesde(catalogo, inicial.contenido) : estadoInicial(catalogo);
  });
  const [errorGuardado, setErrorGuardado] = useState<string | null>(null);
  const [errorNombre, setErrorNombre] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verCartera, setVerCartera] = useState(false);
  const [verAyuda, setVerAyuda] = useState(false);

  // Las mutaciones se crean aquí, al nivel del componente, para que el guardado y el alta compartan la misma caché.
  const guardarBorrador = useGuardarBorrador();
  const crearEstrategia = useCrearEstrategia();
  const vincularBorrador = useVincularBorrador();
  const guardarReceta = useGuardarReceta();
  const patchEstrategia = usePatchEstrategia();
  const editarEstrategia = useEditarEstrategia();
  const apuntar = useApuntar();
  // Lo que había al abrir Editar: solo se manda lo que cambió.
  const original = useRef(edicion?.estado ?? null);

  const revision = useRef(inicial?.revision ?? 0);
  const ultimo = useRef(estado);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cola = useRef<Promise<void>>(Promise.resolve());
  const pilaDeshacer = useRef<Estado[]>([]);

  // El guardado va en serie: dos peticiones con la misma revisión se pisarían en el servidor.
  const persistir = (e: Estado): Promise<void> => {
    cola.current = cola.current.then(async () => {
      try {
        revision.current = await guardarBorrador.mutateAsync({ revision: revision.current, contenido: contenidoDe(e) });
        setErrorGuardado(null);
      } catch {
        setErrorGuardado(t("builder_draft_save_error"));
      }
    });
    return cola.current;
  };

  // Al salir del editor, lo que quedó sin guardar se manda igualmente.
  // Solo al desmontar: lo que quedó pendiente se manda con el último estado.
  useEffect(() => () => {
    if (temporizador.current) {
      clearTimeout(temporizador.current);
      void persistir(ultimo.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const actualizar = (cambios: Partial<Estado>) => {
    const siguiente = { ...ultimo.current, ...cambios };
    ultimo.current = siguiente;
    setEstado(siguiente);
    setError(null);
    // Editar no toca el borrador de Crear.
    if (editando) return;
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => {
      temporizador.current = null;
      void persistir(siguiente);
    }, ESPERA_GUARDADO);
  };

  // Cambiar reglas o excluidas se puede deshacer: el aviso que sale ofrece volver atrás.
  const cambiarReglas = (reglas: Estado["reglas"], texto: string) => {
    const previo = ultimo.current;
    pilaDeshacer.current = [...pilaDeshacer.current.slice(-(PILA_DESHACER - 1)), previo];
    actualizar({ reglas });
    aviso.mostrar({
      texto,
      deshacer: () => {
        const anterior = pilaDeshacer.current.pop();
        if (anterior) actualizar({ reglas: anterior.reglas, excluidas: anterior.excluidas });
      },
    });
  };

  // La cartera se pide con una pausa: al escribir o mover un deslizador no sale una petición por cada paso.
  const recetaActual = recetaDe(estado);
  const clave = JSON.stringify({ ...recetaActual, idea: null });
  const [claveDiferida, setClaveDiferida] = useState(clave);
  useEffect(() => {
    const espera = setTimeout(() => setClaveDiferida(clave), ESPERA_PREVIA);
    return () => clearTimeout(espera);
  }, [clave]);
  const recetaDiferida = useMemo(() => JSON.parse(claveDiferida) as Receta, [claveDiferida]);
  const previa = usePrevia(recetaDiferida, true);
  const datos: PreviewSeleccion | null = previa.data ?? null;
  const elegidas = datos?.elegidas ?? [];

  const faltanReglas = estado.reglas.length === 0;
  const puedeApuntarse = !faltanReglas && !(estado.visibilidad === "publicada" && !estado.declara);
  const paso = Math.min(Math.max(estado.etapa, 0), ULTIMO_PASO);

  const irEtapa = (etapa: number) => actualizar({ etapa });

  // Crea la estrategia, la vincula al borrador, guarda su receta, la publica si toca y la apunta.
  async function apuntarse() {
    setErrorNombre(false);
    if (!estado.nombre.trim()) {
      setErrorNombre(true);
      irEtapa(ULTIMO_PASO);
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      if (temporizador.current) { clearTimeout(temporizador.current); temporizador.current = null; }
      await persistir(ultimo.current);
      const actual = ultimo.current;
      const receta = recetaDe(actual);
      const creada = await crearEstrategia.mutateAsync({ nombre: actual.nombre.trim(), escudo: escudoParaApi(actual.escudo) });
      await vincularBorrador.mutateAsync({ id: creada.id, revision: revision.current });
      await guardarReceta.mutateAsync({
        id: creada.id,
        receta: {
          idea: receta.idea,
          reglas: receta.reglas,
          excluidas: receta.excluidas,
          pesos: receta.pesos,
          n_empresas: receta.n_empresas,
          reparto: receta.reparto,
          max_por_sector: receta.max_por_sector,
        },
      });
      const cambios = {
        ...(actual.visibilidad === "publicada" ? { visibilidad: "publicada" as const } : {}),
        ...(actual.visibilidad === "publicada" && actual.declara ? { declara_posiciones: actual.declara } : {}),
        ...(actual.cadaDia1 !== "revisar" ? { cada_dia_1: actual.cadaDia1 } : {}),
      };
      if (Object.keys(cambios).length > 0) await patchEstrategia.mutateAsync({ id: creada.id, cambios });
      await apuntar.mutateAsync(creada.id);

      // El borrador ya es la estrategia: el editor vuelve a empezar de cero.
      void cliente.invalidateQueries({ queryKey: ["liga", "borrador"] });
      hapticaExito();
      aviso.mostrar({ texto: t("app_crear_apuntada") });
      pilaDeshacer.current = [];
      ultimo.current = estadoInicial(catalogo);
      setEstado(ultimo.current);
      revision.current = 0;
      alTerminar?.();
      router.navigate("/(pestanas)/mias");
      // Tras el primer apuntarse se pregunta una vez por los avisos (sin correo, solo este dispositivo).
      if (avisosPreguntados !== "si") setTimeout(() => router.push("/(acceso)/avisos-alta"), 150);
    } catch (e) {
      hapticaError();
      setError(e instanceof Error ? e.message : t("system_operation_failed"));
    } finally {
      setOcupado(false);
    }
  }

  // Editar: solo lo cambiado va a la estrategia; la receta entera va a su receta. Sin borrador ni jornada nueva.
  async function guardarEdicion() {
    if (!edicion || !original.current) return;
    const actual = ultimo.current;
    const previo = original.current;
    setErrorNombre(false);
    if (!actual.nombre.trim()) {
      setErrorNombre(true);
      irEtapa(ULTIMO_PASO);
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      const escudo = escudoParaApi(actual.escudo);
      const cambios: CambiosEstrategia = {};
      if (actual.nombre.trim() !== previo.nombre.trim()) cambios.nombre = actual.nombre.trim();
      if (JSON.stringify(escudo) !== JSON.stringify(escudoParaApi(previo.escudo))) {
        Object.assign(cambios, { forma: escudo.forma, dibujo: escudo.dibujo, color1: escudo.color1, color2: escudo.color2, iniciales: escudo.iniciales });
      }
      if (actual.visibilidad !== previo.visibilidad) cambios.visibilidad = actual.visibilidad;
      if (Object.keys(cambios).length > 0) await editarEstrategia.mutateAsync({ id: edicion.id, cambios });

      // Declaración y «Cada día 1» tienen su propia petición, como en la web.
      const patch: Partial<{ declara_posiciones: "si" | "no"; cada_dia_1: "revisar" | "mantener" }> = {};
      if (actual.visibilidad === "publicada" && actual.declara && actual.declara !== previo.declara) patch.declara_posiciones = actual.declara;
      if (actual.cadaDia1 !== previo.cadaDia1) patch.cada_dia_1 = actual.cadaDia1;
      if (Object.keys(patch).length > 0) await patchEstrategia.mutateAsync({ id: edicion.id, cambios: patch });

      const receta = recetaDe(actual);
      await guardarReceta.mutateAsync({
        id: edicion.id,
        receta: {
          idea: receta.idea,
          reglas: receta.reglas,
          excluidas: receta.excluidas,
          pesos: receta.pesos,
          n_empresas: receta.n_empresas,
          reparto: receta.reparto,
          max_por_sector: receta.max_por_sector,
        },
      });
      void cliente.invalidateQueries({ queryKey: ["liga", "ficha", edicion.id] });
      hapticaExito();
      aviso.mostrar({ texto: t("app_editar_guardado") });
      router.back();
    } catch (e) {
      hapticaError();
      setError(e instanceof Error ? e.message : t("system_operation_failed"));
    } finally {
      setOcupado(false);
    }
  }

  const colorTexto = color;
  return (
    <View style={[styles.raiz, { backgroundColor: colorTexto.bg }]}>
      <PaginaNivel
        titulo={t(editando ? "builder_edit_title" : "builder_new_title")}
        izquierda={editando ? (
          <BotonCabecera etiqueta={t("app_volver")} alPulsar={() => router.back()}>
            <Svg width={22} height={22} viewBox="0 0 24 24">
              <Path d="M15 5l-7 7 7 7" fill="none" stroke={colorTexto.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </BotonCabecera>
        ) : undefined}
        extraAbajo={editando ? 0 : 76}
        derecha={<Campana sinLeer={sinLeer.data ?? 0} alPulsar={() => router.push("/avisos")} />}
      >
        <Segmento
          opciones={ETAPAS.map((clave, i) => ({ valor: String(i), texto: t(clave) }))}
          valor={String(paso)}
          alElegir={(v) => irEtapa(Number(v))}
          compacto
        />

        <View style={styles.pasoCab}>
          <Text accessibilityRole="header" style={{ color: colorTexto.ink, fontSize: 22, fontWeight: "700", letterSpacing: -0.3, flex: 1 }}>
            {t(PREGUNTAS[paso] ?? PREGUNTAS[0])}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("builder_ayuda_paso_aria")}
            onPress={() => setVerAyuda(true)}
            hitSlop={8}
            style={({ pressed }) => [styles.ayudaBtn, pressed && { opacity: 0.6 }]}
          >
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={colorTexto.accent} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <Circle cx={12} cy={12} r={9.5} />
              <Path d="M12 11v5" />
              <Circle cx={12} cy={8} r={0.6} fill={colorTexto.accent} />
            </Svg>
          </Pressable>
        </View>

        {paso === 0 && (
          <PasoIdea
            idea={estado.idea}
            alCambiar={(idea) => actualizar({ idea })}
            catalogo={catalogo}
            mercado={mercado}
            reglas={estado.reglas}
            estrategiaId={edicion?.id}
            alUsarPropuesta={(reglas) => actualizar({ reglas, etapa: 1 })}
            alEmpezarCon={(estilo) => actualizar({
              reglas: estilo.reglas,
              pesos: { ...estado.pesos, ...estilo.pesos, [PESO_PREGUNTA]: 0 },
              n_empresas: estilo.n_empresas,
              reparto: estilo.reparto,
              max_por_sector: estilo.max_por_sector,
              etapa: 1,
            })}
            alEmpezarDeCero={() => actualizar({ reglas: [], etapa: 1 })}
          />
        )}
        {paso === 1 && (
          <PasoReglas
            catalogo={catalogo}
            mercado={mercado}
            reglas={estado.reglas}
            previa={datos}
            alCambiarReglas={cambiarReglas}
          />
        )}
        {paso === 2 && <PasoCriterios catalogo={catalogo} pesos={estado.pesos} alCambiar={(pesos) => actualizar({ pesos })} />}
        {paso === 3 && (
          <PasoCartera
            previa={datos}
            cargando={previa.isFetching}
            receta={recetaActual}
            excluidas={estado.excluidas}
            alExcluir={(ticker) => {
              const nuevas = [...new Set([...estado.excluidas, ticker])];
              pilaDeshacer.current = [...pilaDeshacer.current.slice(-(PILA_DESHACER - 1)), ultimo.current];
              actualizar({ excluidas: nuevas });
              aviso.mostrar({
                texto: t("app_crear_empresa_quitada", { ticker }),
                deshacer: () => {
                  const anterior = pilaDeshacer.current.pop();
                  if (anterior) actualizar({ reglas: anterior.reglas, excluidas: anterior.excluidas });
                },
              });
            }}
            alRecuperar={(ticker) => actualizar({ excluidas: estado.excluidas.filter((x) => x !== ticker) })}
            cadaDia1={estado.cadaDia1}
            alCambiarCadaDia1={(cadaDia1) => actualizar({ cadaDia1 })}
            opcionesN={catalogo.n_empresas}
            opcionesReparto={catalogo.repartos}
            nEmpresas={estado.n_empresas}
            reparto={estado.reparto}
            maxPorSector={estado.max_por_sector}
            alCambiarConfig={(cambios) => actualizar(cambios)}
            irReglas={() => irEtapa(1)}
            sectores={catalogo.sectores}
          />
        )}
        {paso === 4 && (
          <PasoRevisar
            nombre={estado.nombre}
            alCambiarNombre={(nombre) => { actualizar({ nombre }); if (nombre.trim()) setErrorNombre(false); }}
            errorNombre={errorNombre}
            escudo={estado.escudo}
            alCambiarEscudo={(escudo) => actualizar({ escudo })}
            visibilidad={estado.visibilidad}
            alCambiarVisibilidad={(visibilidad) => actualizar({ visibilidad, ...(visibilidad === "privada" ? { declara: null } : {}) })}
            declara={estado.declara}
            alCambiarDeclara={(declara) => actualizar({ declara })}
            previa={datos}
            faltanReglas={faltanReglas}
            catalogo={catalogo}
            reglas={estado.reglas}
          />
        )}

        {errorGuardado && <Text accessibilityRole="alert" style={{ color: colorTexto.bad, fontSize: 14 }}>{errorGuardado}</Text>}
        {error && <Text accessibilityRole="alert" style={{ color: colorTexto.bad, fontSize: 14 }}>{error}</Text>}
      </PaginaNivel>

      {/* Cápsula de Crear: GlassView nativo sin overflow:hidden en iOS; tonal M3 sólido en Android. */}
      {VIDRIO ? (
        <GlassView style={[styles.dock, { bottom: zona.bottom + 8 }]} glassEffectStyle="regular">
          <Pressable accessibilityRole="button" accessibilityLabel={t("builder_live_title")} onPress={() => setVerCartera(true)} style={styles.carteraBoton}>
            <Text style={{ color: colorTexto.muted, fontSize: 12 }}>{t("builder_live_title")}</Text>
            <Text style={{ color: colorTexto.ink, fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
              {datos ? (
                <>
                  {t("app_crear_n_empresas", { n: elegidas.length })}{" "}
                  <Text style={{ color: colorTexto.muted, fontWeight: "400" }}>
                    {t("builder_dock_de", { total: datos.cumplen_reglas === null ? "–" : cifra(datos.cumplen_reglas, idioma) })}
                  </Text>
                </>
              ) : "-"}
            </Text>
          </Pressable>
          {paso > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("builder_previous_step", { step: t(ETAPAS[paso - 1] ?? ETAPAS[0]) })}
              onPress={() => irEtapa(paso - 1)}
              style={[styles.atras, { backgroundColor: "rgba(127,127,127,0.18)" }]}
            >
              <Text style={{ color: colorTexto.ink, fontSize: 22, lineHeight: 24 }}>‹</Text>
            </Pressable>
          ) : null}
          <View style={styles.continuar}>
            {paso < ULTIMO_PASO ? (
              <Boton pastilla texto={t("builder_live_continue")} onPress={() => irEtapa(paso + 1)} />
            ) : (
              <Boton
                pastilla
                texto={ocupado ? t("builder_saving") : t(editando ? "app_editar_guardar" : "builder_save_signup")}
                onPress={() => void (editando ? guardarEdicion() : apuntarse())}
                deshabilitado={ocupado || !puedeApuntarse}
              />
            )}
          </View>
        </GlassView>
      ) : (
        <View
          style={[
            styles.dock,
            {
              bottom: Platform.OS === "android" && !editando ? Math.max(10, zona.bottom - 10) + ALTURA_BARRA_ANDROID - 2 : zona.bottom + 8,
              backgroundColor: colorTexto.surface2,
              elevation: Platform.OS === "android" ? 4 : 0,
            },
          ]}
        >
          <Pressable accessibilityRole="button" accessibilityLabel={t("builder_live_title")} onPress={() => setVerCartera(true)} style={styles.carteraBoton}>
            <Text style={{ color: colorTexto.muted, fontSize: 12 }}>{t("builder_live_title")}</Text>
            <Text style={{ color: colorTexto.ink, fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
              {datos ? (
                <>
                  {t("app_crear_n_empresas", { n: elegidas.length })}{" "}
                  <Text style={{ color: colorTexto.muted, fontWeight: "400" }}>
                    {t("builder_dock_de", { total: datos.cumplen_reglas === null ? "–" : cifra(datos.cumplen_reglas, idioma) })}
                  </Text>
                </>
              ) : "-"}
            </Text>
          </Pressable>
          {paso > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("builder_previous_step", { step: t(ETAPAS[paso - 1] ?? ETAPAS[0]) })}
              onPress={() => irEtapa(paso - 1)}
              style={[styles.atras, { backgroundColor: colorTexto.raised }]}
            >
              <Text style={{ color: colorTexto.ink, fontSize: 22, lineHeight: 24 }}>‹</Text>
            </Pressable>
          ) : null}
          <View style={styles.continuar}>
            {paso < ULTIMO_PASO ? (
              <Boton pastilla texto={t("builder_live_continue")} onPress={() => irEtapa(paso + 1)} />
            ) : (
              <Boton
                pastilla
                texto={ocupado ? t("builder_saving") : t(editando ? "app_editar_guardar" : "builder_save_signup")}
                onPress={() => void (editando ? guardarEdicion() : apuntarse())}
                deshabilitado={ocupado || !puedeApuntarse}
              />
            )}
          </View>
        </View>
      )}

      <Hoja visible={verCartera} titulo={t("builder_live_title")} onCerrar={() => setVerCartera(false)}>
        <CarteraViva previa={datos} sectores={catalogo.sectores} nEmpresas={estado.n_empresas} />
      </Hoja>
      <HojaAyudaPaso paso={paso} visible={verAyuda} onCerrar={() => setVerAyuda(false)} />
    </View>
  );
}

const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  pasoCab: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  ayudaBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  pagina: { padding: 20, paddingBottom: 24, gap: 14 },
  boton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  dock: {
    position: "absolute", left: 14, right: 14, flexDirection: "row", alignItems: "center", gap: 10,
    paddingVertical: 6, paddingRight: 6, paddingLeft: 18, borderRadius: 30,
  },
  carteraBoton: { minWidth: 92, minHeight: 44, justifyContent: "center" },
  atras: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  continuar: { flex: 1, maxWidth: 190, marginLeft: "auto" },
});
