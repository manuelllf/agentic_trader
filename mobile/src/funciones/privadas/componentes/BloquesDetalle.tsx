import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Chevron } from "@/compartido/ui/Fila";
import { Pie } from "@/compartido/ui/Pie";
import type { PendienteJornada } from "../modelo/ranking";

const ANDROID = Platform.OS === "android";

/** Bloque «Solo estás tú» cuando solo hay un miembro en la liga (captura 06-ios-osc-solitario). */
export function BloqueSolitario({
  codigo,
  esDueno,
  alInvitar,
  alCambiarCodigo,
  alCompara,
  alSalir,
}: {
  codigo: string | null | undefined;
  esDueno: boolean;
  alInvitar: () => void;
  alCambiarCodigo: () => void;
  alCompara: () => void;
  alSalir: () => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  const ripple = ANDROID ? { color: color.accentBg, borderless: false } : undefined;

  return (
    <View>
      <Text accessibilityRole="header" style={[styles.soloTitulo, { color: color.ink }]}>
        {t("app_liga_privadas_solo_estas_tu")}
      </Text>
      <Text style={[styles.soloSub, { color: color.muted }]}>
        {t("app_liga_privadas_solo_estas_tu_d")}
      </Text>

      <View style={[styles.tarjetaCodigo, { backgroundColor: color.surface }]}>
        <Text style={[styles.mini, { color: color.muted }]}>{t("app_liga_privadas_codigo_liga")}</Text>
        <Text selectable style={[styles.codigoGrande, { color: color.ink }]}>
          {codigo ?? "--------"}
        </Text>
        <Boton texto={t("app_privadas_invitar")} deshabilitado={!codigo} onPress={alInvitar} />
        {esDueno && (
          <Pressable
            accessibilityRole="button"
            onPress={alCambiarCodigo}
            hitSlop={8}
            style={({ pressed }) => [styles.cambiarBtn, !ANDROID && pressed && styles.pulsado]}
          >
            <Text style={[styles.enlace, { color: color.accent }]}>{t("app_privadas_codigo_cambiar")}</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.soloAcciones}>
        <Pressable
          accessibilityRole="button"
          onPress={alCompara}
          android_ripple={ripple}
          style={({ pressed }) => [styles.filaAccion, !ANDROID && pressed && styles.pulsado]}
        >
          <Text style={[styles.filaAccionTexto, { color: color.ink }]}>{t("app_liga_privadas_compara_t")}</Text>
          <Chevron />
        </Pressable>
        {!esDueno && (
          <View style={{ marginTop: 8 }}>
            <Boton peligro texto={t("app_liga_privadas_salir")} onPress={alSalir} />
          </View>
        )}
      </View>
    </View>
  );
}

/** Bloque «Sin resultado» de una liga privada: filas sin tarjeta sobre el fondo. */
export function SeccionSinResultado({
  pendientes,
  jornada,
  alCrear,
}: {
  pendientes: readonly PendienteJornada[];
  jornada: number | null;
  alCrear: () => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  if (pendientes.length === 0) return null;

  return (
    <View style={styles.seccion}>
      <View style={styles.secCab}>
        <Text accessibilityRole="header" style={[styles.secTitulo, { color: color.ink }]}>
          {t("app_liga_privadas_sin_resultado")}
        </Text>
        <Text style={[styles.secCuenta, { color: color.muted }]}>{pendientes.length}</Text>
      </View>
      {pendientes.map(({ miembro: m, motivo }, indice) => {
        const subtitulo =
          motivo === "no_estaba" && jornada !== null
            ? t("app_liga_privadas_no_estaba_j", { numero: jornada })
            : motivo === "esperando_cierre"
              ? t("app_liga_privadas_esperando_cierre")
              : m.es_yo
                ? t("app_liga_privadas_crear_nota")
                : t("app_liga_privadas_sin_estrategia");
        return (
          <View
            key={m.alias}
            style={[
              styles.filaSimple,
              indice > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
            ]}
          >
            <View style={styles.filaTexto}>
              <Text style={[styles.filaTitulo, { color: color.ink }]}>
                {m.es_yo ? t("app_liga_privadas_tu") : m.alias}
              </Text>
              <Text style={[styles.filaSub, { color: color.muted }]}>{subtitulo}</Text>
            </View>
            {m.es_yo && motivo === "sin_estrategia" && (
              <Pressable
                accessibilityRole="button"
                onPress={alCrear}
                hitSlop={8}
                style={({ pressed }) => [!ANDROID && pressed && styles.pulsado]}
              >
                <Text style={[styles.enlace, { color: color.accent }]}>
                  {t("app_liga_privadas_crear_accion")}
                </Text>
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
}

/** Acciones inferiores de la página de liga: Invitar, Miembros, Cómo se compara y Salir. */
export function AccionesLiga({
  esDueno,
  nMiembros,
  pie,
  alInvitar,
  alMiembros,
  alCompara,
  alSalir,
}: {
  esDueno: boolean;
  nMiembros: number;
  pie: string | null;
  alInvitar: () => void;
  alMiembros: () => void;
  alCompara: () => void;
  alSalir: () => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  const ripple = ANDROID ? { color: color.accentBg, borderless: false } : undefined;

  return (
    <View style={styles.accionesAbajo}>
      {esDueno && (
        <View style={{ marginBottom: 4 }}>
          <Boton texto={t("app_privadas_invitar")} onPress={alInvitar} />
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={alMiembros}
        android_ripple={ripple}
        style={({ pressed }) => [styles.filaAccion, !ANDROID && pressed && styles.pulsado]}
      >
        <Text style={[styles.filaAccionTexto, { color: color.ink }]}>{t("app_privadas_miembros")}</Text>
        <View style={styles.final}>
          <Text style={[styles.valor, { color: color.muted }]}>{nMiembros}</Text>
          <Chevron />
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={alCompara}
        android_ripple={ripple}
        style={({ pressed }) => [
          styles.filaAccion,
          { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
          !ANDROID && pressed && styles.pulsado,
        ]}
      >
        <Text style={[styles.filaAccionTexto, { color: color.ink }]}>{t("app_liga_privadas_compara_t")}</Text>
        <Chevron />
      </Pressable>
      {!esDueno && (
        <View style={{ marginTop: 4 }}>
          <Boton peligro texto={t("app_liga_privadas_salir")} onPress={alSalir} />
        </View>
      )}
      {pie ? <Pie>{pie}</Pie> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  soloTitulo: { fontSize: 30, lineHeight: 36, fontWeight: "700", letterSpacing: -0.6, marginTop: 18 },
  soloSub: { fontSize: 15, lineHeight: 20, marginTop: 4 },
  tarjetaCodigo: { borderRadius: 16, paddingVertical: 18, paddingHorizontal: 16, marginTop: 20, alignItems: "center" },
  mini: { fontSize: 13, lineHeight: 18 },
  codigoGrande: {
    fontSize: 32,
    lineHeight: 40,
    letterSpacing: 3.8,
    fontWeight: "700",
    marginTop: 6,
    marginBottom: 16,
    fontVariant: ["tabular-nums"],
  },
  cambiarBtn: { minHeight: 44, justifyContent: "center", marginTop: 6 },
  soloAcciones: { marginTop: 20 },
  seccion: { marginTop: 14 },
  secCab: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 6 },
  secTitulo: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
  secCuenta: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  filaSimple: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  filaTexto: { flex: 1, minWidth: 0 },
  filaTitulo: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  filaSub: { fontSize: 15, lineHeight: 20 },
  enlace: { fontSize: 15, fontWeight: "600" },
  accionesAbajo: { marginTop: 20, gap: 4 },
  filaAccion: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 62, paddingVertical: 8 },
  filaAccionTexto: { flex: 1, fontSize: 17, lineHeight: 22 },
  final: { flexDirection: "row", alignItems: "center", gap: 10 },
  valor: { fontSize: 16, fontVariant: ["tabular-nums"] },
  pulsado: { opacity: 0.7 },
});
