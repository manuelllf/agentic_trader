import { Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Hoja } from "@/compartido/ui/Hoja";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { MODOS, type Modo, type Panel } from "../modelo/ranking";
import { BotonRojo, FilaRadio } from "./FilaPrivada";

const ANDROID = Platform.OS === "android";

const ETIQUETA_MODO: Record<Modo, string> = {
  vs: "league_modo_vs",
  rent: "league_orden_rentabilidad",
  pts: "league_modo_puntos",
};

/** Hoja «Qué se muestra» (maqueta HOJ.ordenar): radios para elegir la métrica de la columna. */
export function HojaOrdenar({
  visible,
  panel,
  modoActivo,
  alElegir,
  onCerrar,
}: {
  visible: boolean;
  panel: Panel;
  modoActivo: Modo;
  alElegir: (m: Modo) => void;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  return (
    <Hoja visible={visible} titulo={t("app_liga_privadas_ordenar")} onCerrar={onCerrar}>
      <View accessibilityRole="radiogroup">
        {MODOS[panel].map((m, i) => (
          <FilaRadio
            key={m}
            primera={i === 0}
            texto={t(ETIQUETA_MODO[m])}
            activo={m === modoActivo}
            onPress={() => {
              hapticaSeleccion();
              alElegir(m);
              onCerrar();
            }}
          />
        ))}
      </View>
    </Hoja>
  );
}

/** Hoja «Invitar» (R09): código seleccionable, botón compartir y enlace petróleo «Cambiar código». */
export function HojaInvitar({
  visible,
  nombreLiga,
  codigo,
  onPedirCambio,
  onCerrar,
}: {
  visible: boolean;
  nombreLiga: string;
  codigo: string | null | undefined;
  onPedirCambio: () => void;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  return (
    <Hoja visible={visible} titulo={t("app_privadas_invitar")} onCerrar={onCerrar}>
      <View style={styles.cuerpo}>
        {codigo ? (
          <Text selectable style={[styles.codigo, { color: color.ink, backgroundColor: color.surface2 }]}>
            {codigo}
          </Text>
        ) : null}
        <Boton
          texto={t("app_privadas_codigo_compartir")}
          deshabilitado={!codigo}
          onPress={() => {
            if (codigo) {
              void Share.share({ message: t("app_privadas_compartir", { nombre: nombreLiga, codigo }) });
            }
          }}
        />
        <Pressable
          accessibilityRole="button"
          onPress={onPedirCambio}
          style={({ pressed }) => [styles.botonPlano, !ANDROID && pressed && styles.pulsado]}
        >
          <Text style={[styles.botonPlanoTexto, { color: color.accent }]}>
            {t("app_privadas_codigo_cambiar")}
          </Text>
        </Pressable>
      </View>
    </Hoja>
  );
}

/** Confirmación «¿Cambiar el código?» (maqueta HOJ.codigo). */
export function HojaCambiarCodigo({
  visible,
  cargando,
  onConfirmar,
  onCerrar,
}: {
  visible: boolean;
  cargando: boolean;
  onConfirmar: () => void;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  return (
    <Hoja visible={visible} titulo={t("app_liga_privadas_codigo_cambiar_t")} onCerrar={onCerrar}>
      <View style={styles.cuerpo}>
        <Text style={[styles.frase, { color: color.ink2 }]}>{t("app_liga_privadas_codigo_cambiar_d")}</Text>
        <Boton texto={t("app_liga_privadas_codigo_cambiar_si")} deshabilitado={cargando} onPress={onConfirmar} />
      </View>
    </Hoja>
  );
}

/** Confirmación «¿Salir de la liga?» (maqueta HOJ.salir). */
export function HojaSalirLiga({
  visible,
  cargando,
  onConfirmar,
  onCerrar,
}: {
  visible: boolean;
  cargando: boolean;
  onConfirmar: () => void;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  return (
    <Hoja visible={visible} titulo={t("app_liga_privadas_salir_t")} onCerrar={onCerrar}>
      <View style={styles.cuerpo}>
        <Text style={[styles.frase, { color: color.ink2 }]}>{t("app_liga_privadas_salir_d")}</Text>
        <BotonRojo texto={t("app_liga_privadas_salir_si")} deshabilitado={cargando} onPress={onConfirmar} />
      </View>
    </Hoja>
  );
}

const styles = StyleSheet.create({
  cuerpo: { gap: 12 },
  codigo: {
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: 4.2,
    textAlign: "center",
    padding: 18,
    borderRadius: 16,
    fontVariant: ["tabular-nums"],
    overflow: "hidden",
  },
  botonPlano: { minHeight: 50, alignItems: "center", justifyContent: "center" },
  botonPlanoTexto: { fontSize: 17, fontWeight: "600" },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  pulsado: { opacity: 0.7 },
});
