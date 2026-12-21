import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { altoMedio, DURACION_REORDEN_MS, planReorden, type PosicionFila } from "./reorden";

export type FilaReordenada = { clave: string; nodo: ReactNode };

type Saliente = PosicionFila & { nodo: ReactNode; opacidad: Animated.Value };

const duracion = {
  duration: DURACION_REORDEN_MS,
  easing: Easing.out(Easing.cubic),
  useNativeDriver: true,
} as const;

/**
 * Reorden animado de una lista al cambiar de vista (no al refrescar datos ni al ciclar la métrica):
 * las filas comunes se deslizan a su nuevo sitio y las que entran o salen se funden.
 * El control vive en el padre para sobrevivir al cambio de rama que trae la otra lista.
 */
export function useListaReordenada() {
  const [ciclo, setCiclo] = useState(0);
  const [salientes, setSalientes] = useState<Saliente[]>([]);
  const reducidoRef = useRef(false);
  const medidasRef = useRef(new Map<string, PosicionFila>());
  const trasladoRef = useRef(new Map<string, Animated.Value>());
  const opacidadRef = useRef(new Map<string, Animated.Value>());
  const actualRef = useRef(new Map<string, number>());
  const anterioresRef = useRef<FilaReordenada[]>([]);
  const actualesRef = useRef<FilaReordenada[]>([]);
  const aplicadoRef = useRef(0);
  const animacionRef = useRef<Animated.CompositeAnimation | null>(null);

  // Sin movimiento reducido no hay ni deslizamiento ni fundidos: el cambio es directo.
  useEffect(() => {
    let vivo = true;
    const aplicar = (v: boolean) => {
      reducidoRef.current = v;
    };
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (vivo) aplicar(v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", aplicar);
    return () => {
      vivo = false;
      sub.remove();
    };
  }, []);

  const alCambiarVista = useCallback(() => setCiclo((c) => c + 1), []);

  const trasladoDe = (clave: string) => {
    let valor = trasladoRef.current.get(clave);
    if (!valor) {
      valor = new Animated.Value(0);
      valor.addListener(({ value }) => actualRef.current.set(clave, value));
      trasladoRef.current.set(clave, valor);
    }
    return valor;
  };

  const opacidadDe = (clave: string) => {
    let valor = opacidadRef.current.get(clave);
    if (!valor) {
      valor = new Animated.Value(1);
      opacidadRef.current.set(clave, valor);
    }
    return valor;
  };

  const podar = useCallback(() => {
    const vivas = new Set(actualesRef.current.map((f) => f.clave));
    for (const clave of [...trasladoRef.current.keys()]) {
      if (!vivas.has(clave)) {
        trasladoRef.current.get(clave)?.removeAllListeners();
        trasladoRef.current.delete(clave);
        actualRef.current.delete(clave);
      }
    }
    for (const clave of [...opacidadRef.current.keys()]) {
      if (!vivas.has(clave)) opacidadRef.current.delete(clave);
    }
  }, []);

  useLayoutEffect(() => {
    if (ciclo === aplicadoRef.current) return;
    aplicadoRef.current = ciclo;
    animacionRef.current?.stop();
    animacionRef.current = null;
    const filas = actualesRef.current;
    const anteriores = anterioresRef.current;

    const previas: PosicionFila[] = [];
    for (const f of anteriores) {
      const medida = medidasRef.current.get(f.clave);
      if (medida) previas.push({ clave: f.clave, y: medida.y, alto: medida.alto });
    }

    if (reducidoRef.current) {
      for (const f of filas) {
        trasladoDe(f.clave).stopAnimation();
        trasladoDe(f.clave).setValue(0);
        opacidadDe(f.clave).setValue(1);
      }
      setSalientes([]);
      return;
    }

    const plan = planReorden(
      previas,
      filas.map((f) => f.clave),
      altoMedio(previas),
      actualRef.current,
    );
    const nodoPorClave = new Map(anteriores.map((f) => [f.clave, f.nodo]));
    const animaciones: Animated.CompositeAnimation[] = [];
    for (const m of plan.movimientos) {
      const traslado = trasladoDe(m.clave);
      const opacidad = opacidadDe(m.clave);
      traslado.stopAnimation();
      opacidad.stopAnimation();
      traslado.setValue(m.desde);
      opacidad.setValue(m.entra ? 0 : 1);
      animaciones.push(Animated.timing(traslado, { ...duracion, toValue: 0 }));
      if (m.entra) animaciones.push(Animated.timing(opacidad, { ...duracion, toValue: 1 }));
    }
    // Las salientes se quedan como velo absoluto en su sitio viejo hasta fundirse.
    const salientesNuevos: Saliente[] = plan.salientes.map((s) => {
      const opacidad = opacidadDe(s.clave);
      opacidad.stopAnimation();
      opacidad.setValue(1);
      animaciones.push(Animated.timing(opacidad, { ...duracion, toValue: 0 }));
      return { ...s, nodo: nodoPorClave.get(s.clave) ?? null, opacidad };
    });
    setSalientes(salientesNuevos);
    if (animaciones.length === 0) return;
    const combinada = Animated.parallel(animaciones, { stopTogether: false });
    animacionRef.current = combinada;
    combinada.start();
    // Al interrumpir, la limpieza detiene la animación y este plazo: nada queda a medias.
    const temporizador = setTimeout(() => {
      setSalientes([]);
      podar();
    }, DURACION_REORDEN_MS);
    return () => {
      combinada.stop();
      clearTimeout(temporizador);
    };
    // trasladoDe y opacidadDe solo tocan refs ya creados: basta el ciclo.
  }, [ciclo, podar]);

  useLayoutEffect(() => {
    anterioresRef.current = actualesRef.current;
  });

  const registrarMedida = (clave: string) => (e: LayoutChangeEvent) => {
    medidasRef.current.set(clave, {
      clave,
      y: e.nativeEvent.layout.y,
      alto: e.nativeEvent.layout.height,
    });
  };

  const lista = (filas: FilaReordenada[]) => {
    actualesRef.current = filas;
    return (
      <View>
        {filas.map((f) => (
          <Animated.View
            key={f.clave}
            onLayout={registrarMedida(f.clave)}
            style={{
              opacity: opacidadDe(f.clave),
              transform: [{ translateY: trasladoDe(f.clave) }],
            }}
          >
            {f.nodo}
          </Animated.View>
        ))}
        {salientes.map((s) => (
          <Animated.View
            key={`sale-${s.clave}`}
            pointerEvents="none"
            style={[styles.saliente, { top: s.y, height: s.alto, opacity: s.opacidad }]}
          >
            {s.nodo}
          </Animated.View>
        ))}
      </View>
    );
  };

  return { alCambiarVista, lista };
}

export type ControlReorden = ReturnType<typeof useListaReordenada>;

const styles = StyleSheet.create({
  saliente: { position: "absolute", left: 0, right: 0 },
});
