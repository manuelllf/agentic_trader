"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { convertirFrase, getCatalogoAmpliado, type Catalogo } from "@/lib/liga/api";
import { invalidar, obtener } from "@/lib/liga/cache";
import {
  normalizarRespuestaConvertir,
  planDePasos,
  type PasoComprobacion,
  type PropuestaNormalizada,
} from "./propuesta";

export type EstadoPasos = {
  pasos: PasoComprobacion[];
  indice: number;
  visibles: number;
};

/** Ciclo de propuesta con IA: petición real, pasos progresivos y cancelación sin perder la frase. */
export function usePropuesta(
  catalogo: Catalogo | null,
  estrategiaId?: string,
  alRefrescarCatalogo?: (fresco: Catalogo) => void,
) {
  const t = useTranslations();
  const [propuesta, setPropuesta] = useState<PropuestaNormalizada | null>(null);
  const [pensando, setPensando] = useState<EstadoPasos | null>(null);
  const [quedan, setQuedan] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokenRef = useRef(0);

  useEffect(() => () => {
    abortRef.current?.abort();
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  function limpiar() {
    tokenRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPensando(null);
  }

  function cancelar() {
    limpiar();
    setPropuesta(null);
    setError(null);
  }

  async function proponer(frase: string) {
    const limpia = frase.trim();
    if (!limpia || !catalogo) return;
    if (quedan !== null && quedan <= 0) {
      setError(t("app_crear_sin_usos"));
      return;
    }
    limpiar();
    const token = tokenRef.current;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setError(null);
    setPropuesta(null);
    setPensando({ pasos: [{ tipo: "leyendo", items: [] }], indice: 0, visibles: 0 });

    try {
      const r = await convertirFrase(limpia, estrategiaId, { ampliado: true, signal: ctrl.signal });
      if (tokenRef.current !== token) return;
      if (typeof r === "string") {
        setPensando(null);
        setError(r);
        return;
      }

      let vigente = catalogo;
      const desconocida = (r.propuesta ?? r.reglas ?? []).some(
        (item) => !vigente.reglas.some((c) => c.clave === item.clave && c.frase),
      );
      if (desconocida) {
        invalidar("catalogo-ampliado");
        const fresco = await obtener("catalogo-ampliado", getCatalogoAmpliado);
        if (tokenRef.current !== token) return;
        if (typeof fresco !== "string") {
          vigente = fresco;
          alRefrescarCatalogo?.(fresco);
        }
      }

      const norm = normalizarRespuestaConvertir(r, vigente);
      setQuedan(norm.quedan);
      const pasos = planDePasos(norm.items, vigente, norm.nombres);
      const reduceMotion = typeof window !== "undefined"
        && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (reduceMotion || pasos.length <= 1) {
        setPensando(null);
        setPropuesta(norm);
        return;
      }

      let idx = 1;
      let k = 0;
      setPensando({ pasos, indice: idx, visibles: k });

      const avanzar = () => {
        if (tokenRef.current !== token) return;
        const actual = pasos[idx];
        if (!actual) {
          setPensando(null);
          setPropuesta(norm);
          return;
        }
        if (k < actual.items.length) {
          k += 1;
          setPensando({ pasos, indice: idx, visibles: k });
          timerRef.current = setTimeout(avanzar, 260);
          return;
        }
        idx += 1;
        k = 0;
        if (idx >= pasos.length) {
          setPensando(null);
          setPropuesta(norm);
          return;
        }
        setPensando({ pasos, indice: idx, visibles: k });
        timerRef.current = setTimeout(avanzar, idx < pasos.length - 1 ? 950 : 500);
      };

      timerRef.current = setTimeout(avanzar, pasos[1]?.items.length ? 260 : 950);
    } catch (err) {
      if (tokenRef.current !== token) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setPensando(null);
      setError(t("builder_idea_error"));
    }
  }

  function alternar(indice: number) {
    setPropuesta((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((item, i) => (i === indice ? { ...item, activa: !item.activa } : item)),
      };
    });
  }

  return {
    propuesta,
    pensando,
    quedan,
    error,
    proponer,
    cancelar,
    alternar,
    limpiarError: () => setError(null),
  };
}
