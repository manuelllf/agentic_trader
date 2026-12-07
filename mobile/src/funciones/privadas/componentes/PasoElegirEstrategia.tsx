import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useMisEstrategias, usePortada } from "@/compartido/liga/datos";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { estrategiasApuntadas } from "../modelo/ranking";
import { FilaRadio } from "./FilaPrivada";

type Props = {
  nombreLiga?: string;
  cargandoEnvio: boolean;
  error: string | null;
  alConfirmar: (estrategiaId: string, nombreEstrategia: string) => void;
  alCrearEstrategia: () => void;
};

/** Paso «¿Con qué estrategia entras?» al crear una liga o unirse con código (maqueta HOJ.elegir). */
export function PasoElegirEstrategia({
  nombreLiga,
  cargandoEnvio,
  error,
  alConfirmar,
  alCrearEstrategia,
}: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const estrategias = useMisEstrategias(true);
  const portada = usePortada();
  const [elegida, setElegida] = useState<string | null>(null);

  if (estrategias.isPending) {
    return (
      <View style={styles.esqueletos}>
        <Esqueleto alto={56} ancho="100%" />
        <Esqueleto alto={56} ancho="100%" />
      </View>
    );
  }

  if (estrategias.isError) {
    return (
      <View style={styles.bloque}>
        <Mensaje texto={t("app_privadas_error_carga")} />
        <Boton texto={t("system_error_reintentar")} onPress={() => void estrategias.refetch()} />
      </View>
    );
  }

  const apuntadas = estrategiasApuntadas(estrategias.data ?? []);
  if (apuntadas.length === 0) {
    return (
      <View style={styles.bloque}>
        <Text style={[styles.frase, { color: color.ink2 }]}>
          {t("app_liga_privadas_sin_apuntadas_d")}
        </Text>
        <View style={styles.espacioBoton}>
          <Boton texto={t("app_liga_privadas_crear_accion")} onPress={alCrearEstrategia} />
        </View>
      </View>
    );
  }

  const activa = apuntadas.find((e) => e.id === elegida) ?? apuntadas[0]!;
  const numActual = portada.data?.en_juego?.numero ?? null;
  const numProxima = portada.data?.proxima?.numero ?? null;
  const textoBoton = nombreLiga
    ? t("app_liga_privadas_entrar_en", { nombre: nombreLiga })
    : t("app_liga_privadas_entrar_liga");

  return (
    <View style={styles.bloque}>
      <View accessibilityRole="radiogroup">
        {apuntadas.map((e, i) => {
          const subtitulo =
            e.estado === "jugando"
              ? numActual !== null
                ? t("app_liga_privadas_est_en_curso", { numero: numActual })
                : t("app_liga_privadas_est_en_curso_sin_n")
              : numProxima !== null
                ? t("app_liga_privadas_est_proxima", { numero: numProxima })
                : t("app_liga_privadas_est_proxima_sin_n");
          return (
            <FilaRadio
              key={e.id}
              primera={i === 0}
              texto={e.nombre}
              subtitulo={subtitulo}
              activo={activa.id === e.id}
              onPress={() => {
                hapticaSeleccion();
                setElegida(e.id);
              }}
            />
          );
        })}
      </View>
      <Text style={[styles.nota, { color: color.muted }]}>
        {t("app_liga_privadas_compite_siempre")}
      </Text>
      {error && <Mensaje texto={error} />}
      <Boton
        texto={textoBoton}
        deshabilitado={cargandoEnvio}
        onPress={() => alConfirmar(activa.id, activa.nombre)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  esqueletos: { gap: 12 },
  bloque: { gap: 12 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  espacioBoton: { marginTop: 6 },
  nota: { fontSize: 13, lineHeight: 18, paddingHorizontal: 2 },
});
