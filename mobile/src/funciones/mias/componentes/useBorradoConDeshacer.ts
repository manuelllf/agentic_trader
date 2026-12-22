import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { siguientesOcultas } from "../modelo/borrado";

export const PLAZO_DESHACER_MS = 5000;

type Pendiente = { clave: string; avisoId: string; enviar: () => Promise<void>; alFallar: (error: unknown) => void };

/**
 * Borrado aplazado como en la web: la fila se oculta al momento, el DELETE sale a los 5 s
 * y deshacer en el aviso no envía nada. Al salir de la pantalla el borrado sale igualmente
 * y el aviso se retira en el acto, para que su botón Deshacer nunca quede muerto.
 */
export function useBorradoConDeshacer(presentes: readonly string[] = []) {
  const aviso = useToast();
  const avisoRef = useRef(aviso);
  const [ocultas, setOcultas] = useState<readonly string[]>([]);
  const confirmadasRef = useRef<ReadonlySet<string>>(new Set());
  const presentesRef = useRef(presentes);
  useEffect(() => {
    avisoRef.current = aviso;
  }, [aviso]);
  useEffect(() => {
    presentesRef.current = presentes;
  }, [presentes]);
  const pendienteRef = useRef<Pendiente | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contador = useRef(0);

  const quitarOculta = useCallback((clave: string) => {
    setOcultas((prev) => prev.filter((c) => c !== clave));
  }, []);

  const olvidarConfirmada = useCallback((clave: string) => {
    if (!confirmadasRef.current.has(clave)) return;
    const siguientes = new Set(confirmadasRef.current);
    siguientes.delete(clave);
    confirmadasRef.current = siguientes;
  }, []);

  const ejecutar = useCallback(
    async (pendiente: Pendiente) => {
      if (pendienteRef.current?.clave !== pendiente.clave) return;
      if (temporizador.current) clearTimeout(temporizador.current);
      temporizador.current = null;
      pendienteRef.current = null;
      avisoRef.current.ocultar(pendiente.avisoId);
      try {
        await pendiente.enviar();
        // Sigue oculta hasta que el refresco ya no la devuelva: sin destape no hay destello.
        const siguientes = new Set(confirmadasRef.current);
        siguientes.add(pendiente.clave);
        confirmadasRef.current = siguientes;
      } catch (e) {
        quitarOculta(pendiente.clave);
        pendiente.alFallar(e);
      }
    },
    [quitarOculta],
  );
  const ejecutarRef = useRef(ejecutar);
  useEffect(() => {
    ejecutarRef.current = ejecutar;
  }, [ejecutar]);

  const empezar = useCallback(
    ({
      clave,
      texto,
      enviar,
      alFallar,
    }: {
      clave: string;
      texto: string;
      enviar: () => Promise<void>;
      alFallar: (error: unknown) => void;
    }) => {
      const anterior = pendienteRef.current;
      if (anterior && anterior.clave !== clave) {
        void ejecutarRef.current(anterior);
      }
      contador.current += 1;
      const avisoId = `borrado:${contador.current}:${clave}`;
      const pendiente: Pendiente = { clave, avisoId, enviar, alFallar };
      pendienteRef.current = pendiente;
      setOcultas((prev) => (prev.includes(clave) ? prev : [...prev, clave]));
      avisoRef.current.mostrar({
        texto,
        id: avisoId,
        duracionMs: PLAZO_DESHACER_MS,
        deshacer: () => {
          if (pendienteRef.current?.clave !== clave) return;
          if (temporizador.current) clearTimeout(temporizador.current);
          temporizador.current = null;
          pendienteRef.current = null;
          olvidarConfirmada(clave);
          quitarOculta(clave);
        },
      });
      if (temporizador.current) clearTimeout(temporizador.current);
      temporizador.current = setTimeout(() => void ejecutarRef.current(pendiente), PLAZO_DESHACER_MS);
    },
    [olvidarConfirmada, quitarOculta],
  );

  // Al desmontar, el borrado pendiente no se pierde: sale sin esperar el plazo y el aviso se retira.
  useEffect(
    () => () => {
      const pendiente = pendienteRef.current;
      if (pendiente) {
        avisoRef.current.ocultar(pendiente.avisoId);
        void pendiente.enviar().catch(() => {});
      }
      pendienteRef.current = null;
      if (temporizador.current) clearTimeout(temporizador.current);
    },
    [],
  );

  const presentesClave = presentes.join("");
  useEffect(() => {
    const actuales = presentesRef.current;
    setOcultas((prev) => {
      const siguientes = siguientesOcultas(prev, [...confirmadasRef.current], actuales);
      if (siguientes.length === prev.length) return prev;
      const confirmadas = new Set(confirmadasRef.current);
      confirmadas.forEach((clave) => {
        if (!actuales.includes(clave)) confirmadas.delete(clave);
      });
      confirmadasRef.current = confirmadas;
      return siguientes;
    });
  }, [presentesClave]);

  const estaOculta = useCallback((clave: string) => ocultas.includes(clave), [ocultas]);

  return { empezar, estaOculta };
}
