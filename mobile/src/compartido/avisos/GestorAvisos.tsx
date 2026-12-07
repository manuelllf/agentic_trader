import { useEffect } from "react";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useAvisosSinLeer } from "@/compartido/liga/datos";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { notificaciones } from "./puerto";

/** Lo que hace la app con los avisos sin pantalla propia: canales, insignia y abrir lo tocado. */
export function GestorAvisos() {
  const t = useTranslations();
  const router = useRouter();
  const dentro = useSesion().estado === "dentro";
  const sinLeer = useAvisosSinLeer(dentro);

  useEffect(() => {
    void notificaciones().crearCanales({
      cartera: t("app_avisos_canal_cartera"),
      resultados: t("app_avisos_canal_resultados"),
      incidencias: t("app_avisos_canal_incidencias"),
    });
    return notificaciones().alTocar((ruta) => router.push(ruta as never));
    // Los canales se crean una vez al arrancar, con el idioma de ese momento.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (sinLeer.data !== undefined) void notificaciones().ajustarInsignia(sinLeer.data);
  }, [sinLeer.data]);

  return null;
}
