import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useTranslations } from "use-intl";
import { ErrorApi } from "@/compartido/api/Api";
import { useConvertirFrase } from "../consultas/crear";
import { normalizarRespuestaConvertir, planDePasos, type PasoComprobacion } from "../modelo/propuesta";
import type { Catalogo, PropuestaNormalizada } from "../modelo/tipos";

type EstadoPasos = {
  pasos: PasoComprobacion[];
  indice: number;
  visibles: number;
};

/** Ciclo de propuesta con IA: petición real, pasos progresivos, cancelación y errores sin perder la frase. */
export function usePropuesta(catalogo: Catalogo | undefined, estrategiaId?: string) {
  const t = useTranslations();
  const convertir = useConvertirFrase();
  const [propuesta, setPropuesta] = useState<PropuestaNormalizada | null>(null);
  const [pensando, setPensando] = useState<EstadoPasos | null>(null);
  const [quedan, setQuedan] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokenRef = useRef(0);
  const reduceMotionRef = useRef(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      reduceMotionRef.current = v;
    });
    return () => {
      abortRef.current?.abort();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const limpiar = useCallback(() => {
    tokenRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPensando(null);
  }, []);

  const cancelar = useCallback(() => {
    limpiar();
    setPropuesta(null);
    setError(null);
  }, [limpiar]);

  const proponer = useCallback((frase: string) => {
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

    convertir.mutate(
      { frase: limpia, estrategiaId, signal: ctrl.signal },
      {
        onSuccess: ({ respuesta, catalogo: fresco }) => {
          if (tokenRef.current !== token) return;
          const vigente = fresco ?? catalogo;
          const norm = normalizarRespuestaConvertir(respuesta, vigente);
          setQuedan(norm.quedan);
          const pasos = planDePasos(norm.items, vigente, norm.nombres);
          if (reduceMotionRef.current || pasos.length <= 1) {
            setPensando(null);
            setPropuesta(norm);
            return;
          }
          // «Leyendo tu idea» ya terminó con la respuesta real; se recorren los pasos restantes.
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
        },
        onError: (err) => {
          if (tokenRef.current !== token) return;
          if (err instanceof Error && err.name === "AbortError") return;
          setPensando(null);
          if (err instanceof ErrorApi && err.estado === 429) {
            setError(t("app_crear_error_limite"));
          } else {
            setError(t("builder_idea_error"));
          }
        },
      },
    );
  }, [catalogo, convertir, estrategiaId, limpiar, quedan, t]);

  const alternar = useCallback((indice: number) => {
    setPropuesta((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((item, i) => (i === indice ? { ...item, activa: !item.activa } : item)),
      };
    });
  }, []);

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
