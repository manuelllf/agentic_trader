"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  actualizarEstrategia,
  apuntar,
  crearEstrategia,
  crearReceta,
  guardarBorrador,
  previsualizarSeleccion,
  vincularBorrador,
  type Catalogo,
  type ContenidoBorrador,
  type EstrategiaPatch,
  type PreviewSeleccion,
  type RecetaEntrada,
} from "@/lib/liga/api";
import { destinoConAvisos } from "@/lib/liga/avisos";
import { invalidar, leerFresco, obtener } from "@/lib/liga/cache";
import { clavePreviaEstudio } from "./cargaEdicion";
import { ajustarNEmpresas, escudoParaApi } from "./cartera";
import {
  accionAlCerrarEstudio,
  contenidoDe,
  estadoDePartida,
  recetaDe,
  type EntradaEstudio,
  type EstadoEstudio,
} from "./estado";

const ESPERA_GUARDADO = 1200;
const ESPERA_PREVIA = 350;
const PILA_DESHACER = 20;

export type FaseEstudio = "texto" | "firmar";
export type AvisoEstudio = { id: number; texto: string; deshacer?: () => void };

type Opciones = {
  catalogo: Catalogo;
  inicial: { revision: number; contenido: ContenidoBorrador } | null;
  entrada?: EntradaEstudio | null;
  edicion?: { id: string; estado: EstadoEstudio };
  quitadasFuera?: string[];
  alVolverInicio?: (avisoTexto?: string) => void;
};

function anadirCache(mapa: Map<string, PreviewSeleccion>, clave: string, valor: PreviewSeleccion) {
  const sig = new Map(mapa);
  sig.delete(clave);
  sig.set(clave, valor);
  if (sig.size > 10) sig.delete(sig.keys().next().value!);
  return sig;
}

/** Estado del estudio: autoguardado en serie, deshacer, previa con muro, cierre como lista y alta. */
export function useEstadoEstudio(opciones: Opciones) {
  const { catalogo, inicial, entrada, edicion, quitadasFuera, alVolverInicio } = opciones;
  const editando = edicion !== undefined;
  const t = useTranslations();
  const router = useRouter();

  const [estado, setEstado] = useState<EstadoEstudio>(() => estadoDePartida(opciones));
  const [fase, setFase] = useState<FaseEstudio>("texto");
  const [nombresExtra, setNombresExtra] = useState<Record<string, string>>(() => ({ ...(entrada?.nombres ?? {}) }));
  const [errorGuardado, setErrorGuardado] = useState<string | null>(null);
  const [errorNombre, setErrorNombre] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<AvisoEstudio | null>(null);

  // La primera vista previa de una edición se comparte con la que se adelantó al abrir el menú.
  const [clavePrimera] = useState(() => (edicion ? clavePreviaEstudio(recetaDe(edicion.estado)) : null));
  const [previewCache, setPreviewCache] = useState(() => {
    const lista = clavePrimera ? leerFresco<PreviewSeleccion | string>(`preview-estudio:${clavePrimera}`) : undefined;
    return new Map<string, PreviewSeleccion>(clavePrimera && lista && typeof lista !== "string" ? [[clavePrimera, lista]] : []);
  });
  const [previewMostrado, setPreviewMostrado] = useState<PreviewSeleccion | null>(
    () => [...previewCache.values()][0] ?? null);
  const [previewError, setPreviewError] = useState<{ clave: string; mensaje: string } | null>(null);

  const original = useRef(edicion?.estado ?? null);
  const revision = useRef(inicial?.revision ?? 0);
  const ultimo = useRef(estado);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cola = useRef<Promise<void>>(Promise.resolve());
  const pilaDeshacer = useRef<EstadoEstudio[]>([]);
  const cerradoRef = useRef(false);
  const avisoSeq = useRef(0);

  function mostrarAviso(texto: string, deshacer?: () => void) {
    avisoSeq.current += 1;
    setAviso({ id: avisoSeq.current, texto, deshacer });
  }

  function persistir(e: EstadoEstudio): Promise<void> {
    cola.current = cola.current.then(async () => {
      const r = await guardarBorrador("nueva", revision.current, contenidoDe(e));
      if (typeof r === "string") {
        setErrorGuardado(t("builder_draft_save_error"));
        return;
      }
      revision.current = r.revision;
      setErrorGuardado(null);
    });
    return cola.current;
  }

  useEffect(() => () => {
    if (!editando && !cerradoRef.current && temporizador.current) {
      clearTimeout(temporizador.current);
      void persistir(ultimo.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function actualizar(cambios: Partial<EstadoEstudio>) {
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
  }

  function cambiarReglas(reglas: EstadoEstudio["reglas"], texto?: string) {
    const previo = ultimo.current;
    pilaDeshacer.current = [...pilaDeshacer.current.slice(-(PILA_DESHACER - 1)), previo];
    const nAjustado = ajustarNEmpresas(previo.n_empresas, reglas, catalogo.reglas);
    actualizar({ reglas, n_empresas: nAjustado });
    if (texto) {
      mostrarAviso(texto, () => {
        const anterior = pilaDeshacer.current.pop();
        if (anterior) actualizar({ reglas: anterior.reglas, excluidas: anterior.excluidas, n_empresas: anterior.n_empresas });
      });
    }
  }

  function excluirEmpresa(ticker: string, nombre: string) {
    if (ultimo.current.excluidas.length >= catalogo.max_excluidas) return;
    const previo = ultimo.current;
    pilaDeshacer.current = [...pilaDeshacer.current.slice(-(PILA_DESHACER - 1)), previo];
    setNombresExtra((m) => ({ ...m, [ticker]: nombre }));
    actualizar({ excluidas: [...new Set([...previo.excluidas, ticker])] });
    mostrarAviso(t("app_crear_sale_cartera", { nombre }), () => {
      const anterior = pilaDeshacer.current.pop();
      if (anterior) actualizar({ reglas: anterior.reglas, excluidas: anterior.excluidas });
    });
  }

  // Lo quitado o recuperado en la cartera de la semana ya está guardado: se suma al estudio para que
  // guardar la edición no lo deshaga, sin tocar lo demás que se esté editando.
  const claveFuera = quitadasFuera ? quitadasFuera.join(",") : null;
  const fueraPrevia = useRef(claveFuera);
  useEffect(() => {
    const antes = fueraPrevia.current;
    fueraPrevia.current = claveFuera;
    if (antes === null || claveFuera === null || antes === claveFuera) return;
    const previas = antes.split(",").filter(Boolean);
    const nuevas = claveFuera.split(",").filter(Boolean);
    const quedan = ultimo.current.excluidas.filter((x) => !previas.includes(x) || nuevas.includes(x));
    actualizar({ excluidas: [...new Set([...quedan, ...nuevas.filter((x) => !previas.includes(x))])] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveFuera]);

  function recuperarEmpresa(ticker: string) {
    actualizar({ excluidas: ultimo.current.excluidas.filter((x) => x !== ticker) });
  }

  const recetaActual = recetaDe(estado);
  const clavePrevia = clavePreviaEstudio(recetaActual);
  const cacheada = previewCache.get(clavePrevia) ?? null;

  useEffect(() => {
    if (cacheada) return;
    const body = JSON.parse(clavePrevia) as RecetaEntrada & { muro: boolean };
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      const clave = `preview-estudio:${clavePrevia}`;
      const pedida = clavePrevia === clavePrimera
        ? obtener<PreviewSeleccion | string>(clave, (senal) => previsualizarSeleccion(body, senal))
        : previsualizarSeleccion(body, ctrl.signal);
      void pedida
        .then((r) => {
          if (ctrl.signal.aborted) return;
          if (typeof r === "string") {
            invalidar(clave);
            setPreviewError({ clave: clavePrevia, mensaje: r });
            return;
          }
          setPreviewCache((prev) => anadirCache(prev, clavePrevia, r));
          setPreviewMostrado(r);
        })
        .catch((err: unknown) => {
          if (ctrl.signal.aborted) return;
          setPreviewError({
            clave: clavePrevia,
            mensaje: err instanceof Error ? err.message : t("builder_preview_refresh_error"),
          });
        });
    }, clavePrevia === clavePrimera ? 0 : ESPERA_PREVIA);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [clavePrevia, clavePrimera, cacheada, t]);

  const datos = cacheada ?? previewMostrado;
  const errorPrevia = !cacheada && previewError?.clave === clavePrevia ? previewError.mensaje : null;
  const cargandoPrevia = !cacheada && !errorPrevia;

  const nombres: Record<string, string> = { ...nombresExtra };
  if (datos) {
    for (const e of datos.elegidas) {
      const nom = e.corto ?? e.nombre;
      if (nom) nombres[e.ticker] = nom;
    }
    for (const c of datos.conocidas ?? []) {
      if (c.nombre) nombres[c.ticker] = c.nombre;
    }
  }

  function registrarNombres(mapa: Record<string, string>) {
    if (Object.keys(mapa).length > 0) setNombresExtra((prev) => ({ ...prev, ...mapa }));
  }

  async function crearConReceta(actual: EstadoEstudio, nombreFinal: string, yApuntar: boolean): Promise<string | null> {
    if (temporizador.current) {
      clearTimeout(temporizador.current);
      temporizador.current = null;
    }
    await persistir(actual);
    const receta = recetaDe(actual);
    const creada = await crearEstrategia(nombreFinal, escudoParaApi(actual.escudo));
    if (typeof creada === "string") return creada;
    const vinculada = await vincularBorrador(creada.id, revision.current);
    if (typeof vinculada === "string") return vinculada;
    const rec = await crearReceta(creada.id, receta);
    if (typeof rec === "string") return rec;
    const cambios: EstrategiaPatch = {};
    if (actual.visibilidad === "publicada") cambios.visibilidad = "publicada";
    if (actual.visibilidad === "publicada" && actual.declara) cambios.declara_posiciones = actual.declara;
    if (actual.cadaDia1 !== "revisar") cambios.cada_dia_1 = actual.cadaDia1;
    if (Object.keys(cambios).length > 0) {
      const parchada = await actualizarEstrategia(creada.id, cambios);
      if (typeof parchada === "string") return parchada;
    }
    if (yApuntar) {
      const ap = await apuntar(creada.id);
      if (typeof ap === "string") return ap;
      invalidar("portada", "seguimiento");
    }
    invalidar("mis-estrategias");
    return null;
  }

  async function cerrar() {
    if (ocupado) return;
    const accion = accionAlCerrarEstudio({ editando, numReglas: ultimo.current.reglas.length });
    if (accion === "descartar") {
      cerradoRef.current = true;
      router.push("/mias");
      return;
    }
    if (accion === "dejar_borrador") {
      if (temporizador.current) {
        clearTimeout(temporizador.current);
        temporizador.current = null;
        void persistir(ultimo.current);
      }
      cerradoRef.current = true;
      if (alVolverInicio) alVolverInicio();
      else router.push("/crear");
      return;
    }
    setOcupado(true);
    try {
      const actual = ultimo.current;
      const err = await crearConReceta(actual, actual.nombre.trim() || t("app_crear_sin_nombre"), false);
      cerradoRef.current = true;
      if (alVolverInicio) alVolverInicio(err ? undefined : t("app_crear_guardada_lista"));
      else router.push("/mias");
    } finally {
      setOcupado(false);
    }
  }

  async function guardarLista() {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      const actual = ultimo.current;
      const err = await crearConReceta(actual, actual.nombre.trim() || t("app_crear_sin_nombre"), false);
      if (err) {
        setError(err);
        return;
      }
      cerradoRef.current = true;
      router.push("/mias");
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
      const err = await crearConReceta(ultimo.current, ultimo.current.nombre.trim(), true);
      if (err) {
        setError(err);
        return;
      }
      cerradoRef.current = true;
      // Quien dijo «ahora no» a los avisos en el alta los vuelve a ver aquí, con la estrategia ya apuntada.
      router.push(await destinoConAvisos("estrategia", "/mias"));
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
      const cambios: EstrategiaPatch = {};
      if (actual.nombre.trim() !== previo.nombre.trim()) cambios.nombre = actual.nombre.trim();
      if (JSON.stringify(escudo) !== JSON.stringify(escudoParaApi(previo.escudo))) {
        Object.assign(cambios, escudo);
      }
      if (actual.visibilidad !== previo.visibilidad) cambios.visibilidad = actual.visibilidad;
      if (actual.visibilidad === "publicada" && actual.declara && actual.declara !== previo.declara) {
        cambios.declara_posiciones = actual.declara;
      }
      if (actual.cadaDia1 !== previo.cadaDia1) cambios.cada_dia_1 = actual.cadaDia1;
      if (Object.keys(cambios).length > 0) {
        const res = await actualizarEstrategia(edicion.id, cambios);
        if (typeof res === "string") {
          setError(res);
          return;
        }
      }
      const rec = await crearReceta(edicion.id, recetaDe(actual));
      if (typeof rec === "string") {
        setError(rec);
        return;
      }
      invalidar("mis-estrategias");
      invalidar(`estrategia:${edicion.id}`);
      cerradoRef.current = true;
      router.push("/mias");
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
    cargandoPrevia,
    errorPrevia,
    recetaActual,
    errorGuardado,
    errorNombre,
    setErrorNombre,
    ocupado,
    error,
    aviso,
    limpiarAviso: () => setAviso(null),
    mostrarAviso,
    actualizar,
    cambiarReglas,
    excluirEmpresa,
    recuperarEmpresa,
    cerrar,
    guardarLista,
    apuntarse,
    guardarEdicion,
  };
}
