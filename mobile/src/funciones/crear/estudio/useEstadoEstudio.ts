import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "use-intl";
import {
  useApuntar,
  useCrearEstrategia,
  useEditarEstrategia,
  useGuardarReceta,
  usePatchEstrategia,
  useVincularBorrador,
  type CambiosEstrategia,
} from "@/compartido/liga/estrategias";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { hapticaError, hapticaExito } from "@/compartido/ui/haptica";
import { useGuardarBorrador, usePrevia } from "../consultas/crear";
import { accionAlCerrarEstudio, ajustarNEmpresas } from "../modelo/cartera";
import { contenidoDe, estadoDesde, estadoInicial, recetaDe, type Estado } from "../modelo/estado";
import type { EntradaEstudio } from "../modelo/puente";
import { escudoParaApi } from "../modelo/receta";
import type { Catalogo, ContenidoBorrador, PreviewSeleccion, Receta } from "../modelo/tipos";

const ESPERA_GUARDADO = 1200;
const ESPERA_PREVIA = 350;
const PILA_DESHACER = 20;

export type FaseEstudio = "texto" | "firmar";

type Opciones = {
  catalogo: Catalogo;
  inicial: { revision: number; contenido: ContenidoBorrador } | null;
  entrada?: EntradaEstudio | null;
  edicion?: { id: string; estado: Estado };
};

function estadoDePartida({ catalogo, inicial, entrada, edicion }: Opciones): Estado {
  if (edicion) return edicion.estado;
  if (entrada) {
    const base = estadoInicial(catalogo);
    const reglas = entrada.reglas ?? [];
    const nBase = entrada.n_empresas ?? base.n_empresas;
    return {
      ...base,
      idea: entrada.idea ?? "",
      reglas,
      pesos: entrada.pesos ? { ...base.pesos, ...entrada.pesos } : base.pesos,
      n_empresas: ajustarNEmpresas(nBase, reglas, catalogo.reglas),
      reparto: entrada.reparto ?? base.reparto,
      max_por_sector: entrada.max_por_sector ?? base.max_por_sector,
    };
  }
  return inicial ? estadoDesde(catalogo, inicial.contenido) : estadoInicial(catalogo);
}

/** Estado, autoguardado en serie, deshacer, cierre como Lista y alta del Estudio. */
export function useEstadoEstudio(opciones: Opciones) {
  const { catalogo, inicial, entrada, edicion } = opciones;
  const editando = edicion !== undefined;
  const t = useTranslations();
  const router = useRouter();
  const aviso = useToast();
  const cliente = useQueryClient();
  const [avisosPreguntados] = usePreferencia<"si" | "no">("avisos.preguntado", "no", ["si", "no"]);

  const [estado, setEstado] = useState<Estado>(() => estadoDePartida(opciones));
  const [fase, setFase] = useState<FaseEstudio>("texto");
  const [nombresExtra, setNombresExtra] = useState<Record<string, string>>(() => ({ ...(entrada?.nombres ?? {}) }));
  const [errorGuardado, setErrorGuardado] = useState<string | null>(null);
  const [errorNombre, setErrorNombre] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const guardarBorrador = useGuardarBorrador();
  const crearEstrategia = useCrearEstrategia();
  const vincularBorrador = useVincularBorrador();
  const guardarReceta = useGuardarReceta();
  const patchEstrategia = usePatchEstrategia();
  const editarEstrategia = useEditarEstrategia();
  const apuntar = useApuntar();

  const original = useRef(edicion?.estado ?? null);
  const revision = useRef(inicial?.revision ?? 0);
  const ultimo = useRef(estado);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cola = useRef<Promise<void>>(Promise.resolve());
  const pilaDeshacer = useRef<Estado[]>([]);
  const cerradoRef = useRef(false);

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

  useEffect(() => () => {
    if (!editando && !cerradoRef.current && temporizador.current) {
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
    if (editando) return;
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => {
      temporizador.current = null;
      void persistir(siguiente);
    }, ESPERA_GUARDADO);
  };

  const cambiarReglas = (reglas: Estado["reglas"], texto?: string) => {
    const previo = ultimo.current;
    pilaDeshacer.current = [...pilaDeshacer.current.slice(-(PILA_DESHACER - 1)), previo];
    const nAjustado = ajustarNEmpresas(previo.n_empresas, reglas, catalogo.reglas);
    actualizar({ reglas, n_empresas: nAjustado });
    if (texto) {
      aviso.mostrar({
        texto,
        deshacer: () => {
          const anterior = pilaDeshacer.current.pop();
          if (anterior) actualizar({ reglas: anterior.reglas, excluidas: anterior.excluidas, n_empresas: anterior.n_empresas });
        },
      });
    }
  };

  const excluirEmpresa = (ticker: string, nombre: string) => {
    if (ultimo.current.excluidas.length >= catalogo.max_excluidas) return;
    const previo = ultimo.current;
    pilaDeshacer.current = [...pilaDeshacer.current.slice(-(PILA_DESHACER - 1)), previo];
    setNombresExtra((m) => ({ ...m, [ticker]: nombre }));
    actualizar({ excluidas: [...new Set([...previo.excluidas, ticker])] });
    aviso.mostrar({
      texto: t("app_crear_sale_cartera", { nombre }),
      deshacer: () => {
        const anterior = pilaDeshacer.current.pop();
        if (anterior) actualizar({ reglas: anterior.reglas, excluidas: anterior.excluidas });
      },
    });
  };

  const recuperarEmpresa = (ticker: string) => {
    actualizar({ excluidas: ultimo.current.excluidas.filter((x) => x !== ticker) });
  };

  const recetaActual = recetaDe(estado);
  const clave = JSON.stringify({ ...recetaActual, idea: null });
  const [claveDiferida, setClaveDiferida] = useState(clave);
  useEffect(() => {
    const espera = setTimeout(() => setClaveDiferida(clave), ESPERA_PREVIA);
    return () => clearTimeout(espera);
  }, [clave]);
  const recetaDiferida = useMemo(() => JSON.parse(claveDiferida) as Receta, [claveDiferida]);
  const previa = usePrevia(recetaDiferida, true, true);
  const datos: PreviewSeleccion | null = previa.data ?? null;

  // Combina nombres de la propuesta, exclusiones y la previa actual sin efectos extra.
  const nombres = useMemo(() => {
    const mapa: Record<string, string> = { ...nombresExtra };
    if (datos) {
      for (const e of datos.elegidas) {
        const nom = e.corto ?? e.nombre;
        if (nom) mapa[e.ticker] = nom;
      }
      for (const c of datos.conocidas ?? []) {
        if (c.nombre) mapa[c.ticker] = c.nombre;
      }
    }
    return mapa;
  }, [nombresExtra, datos]);

  const registrarNombres = (mapa: Record<string, string>) => {
    if (Object.keys(mapa).length > 0) setNombresExtra((prev) => ({ ...prev, ...mapa }));
  };

  async function crearConReceta(actual: Estado, nombreFinal: string, yApuntar: boolean) {
    if (temporizador.current) { clearTimeout(temporizador.current); temporizador.current = null; }
    await persistir(actual);
    const receta = recetaDe(actual);
    const creada = await crearEstrategia.mutateAsync({ nombre: nombreFinal, escudo: escudoParaApi(actual.escudo) });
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
    if (yApuntar) await apuntar.mutateAsync(creada.id);
    void cliente.invalidateQueries({ queryKey: ["liga", "borrador"] });
    void cliente.invalidateQueries({ queryKey: ["liga", "estrategias"] });
  }

  async function cerrar() {
    if (ocupado) return;
    const accion = accionAlCerrarEstudio({ editando, numReglas: ultimo.current.reglas.length });
    if (accion === "descartar") {
      cerradoRef.current = true;
      router.back();
      return;
    }
    if (accion === "dejar_borrador") {
      if (temporizador.current) {
        clearTimeout(temporizador.current);
        temporizador.current = null;
        void persistir(ultimo.current);
      }
      cerradoRef.current = true;
      router.back();
      return;
    }
    // Con reglas nuevas sin apuntar: se guarda como Lista.
    setOcupado(true);
    try {
      const actual = ultimo.current;
      await crearConReceta(actual, actual.nombre.trim() || t("app_crear_sin_nombre"), false);
      cerradoRef.current = true;
      aviso.mostrar({ texto: t("app_crear_guardada_lista") });
      router.back();
    } catch {
      // Si falla la red al cerrar, deja el borrador y vuelve atrás sin atrapar al usuario.
      cerradoRef.current = true;
      router.back();
    } finally {
      setOcupado(false);
    }
  }

  async function apuntarse() {
    setErrorNombre(false);
    if (!ultimo.current.nombre.trim()) {
      setErrorNombre(true);
      setFase("firmar");
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      const actual = ultimo.current;
      await crearConReceta(actual, actual.nombre.trim(), true);
      cerradoRef.current = true;
      hapticaExito();
      aviso.mostrar({ texto: t("app_crear_apuntada") });
      router.navigate("/(pestanas)/mias");
      if (avisosPreguntados !== "si") setTimeout(() => router.push("/(acceso)/avisos-alta"), 150);
    } catch (e) {
      hapticaError();
      setError(e instanceof Error ? e.message : t("system_operation_failed"));
    } finally {
      setOcupado(false);
    }
  }

  async function guardarEdicion() {
    if (!edicion || !original.current) return;
    const actual = ultimo.current;
    const previo = original.current;
    setErrorNombre(false);
    if (!actual.nombre.trim()) {
      setErrorNombre(true);
      setFase("firmar");
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      const escudo = escudoParaApi(actual.escudo);
      const cambios: CambiosEstrategia = {};
      if (actual.nombre.trim() !== previo.nombre.trim()) cambios.nombre = actual.nombre.trim();
      if (JSON.stringify(escudo) !== JSON.stringify(escudoParaApi(previo.escudo))) {
        Object.assign(cambios, {
          forma: escudo.forma,
          dibujo: escudo.dibujo,
          color1: escudo.color1,
          color2: escudo.color2,
          iniciales: escudo.iniciales,
        });
      }
      if (actual.visibilidad !== previo.visibilidad) cambios.visibilidad = actual.visibilidad;
      if (Object.keys(cambios).length > 0) await editarEstrategia.mutateAsync({ id: edicion.id, cambios });

      const patch: Partial<{ declara_posiciones: "si" | "no"; cada_dia_1: "revisar" | "mantener" }> = {};
      if (actual.visibilidad === "publicada" && actual.declara && actual.declara !== previo.declara) {
        patch.declara_posiciones = actual.declara;
      }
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
      cerradoRef.current = true;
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

  return {
    estado,
    editando,
    fase,
    setFase,
    nombres,
    registrarNombres,
    previa: datos,
    cargandoPrevia: previa.isFetching,
    falloPrevia: previa.isError,
    reintentarPrevia: () => { void previa.refetch(); },
    recetaActual,
    errorGuardado,
    errorNombre,
    setErrorNombre,
    ocupado,
    error,
    actualizar,
    cambiarReglas,
    excluirEmpresa,
    recuperarEmpresa,
    cerrar,
    apuntarse,
    guardarEdicion,
  };
}
