import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { Hoja } from "@/compartido/ui/Hoja";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Vacio } from "@/compartido/ui/Vacio";
import { BotonRojo } from "../componentes/FilaPrivada";
import { useExpulsar, useLiga } from "../consultas/ligas";
import type { Miembro } from "../modelo/ranking";

const ANDROID = Platform.OS === "android";

/** Miembros de la liga: filas sobre la hoja, sin tarjeta ni monograma, con enlace «Expulsar». */
export function HojaMiembros({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const sesion = useSesion();
  const dentro = sesion.estado === "dentro";
  const liga = useLiga(id, dentro);
  const expulsar = useExpulsar();
  const [alias, setAlias] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const detalle = liga.data;
  const miembros = (detalle?.miembros ?? []) as unknown as Miembro[];

  return (
    <PaginaDetalle hoja titulo={t("app_privadas_miembros")}>
      {liga.isPending ? (
        <View style={{ gap: 12 }}>
          <Esqueleto alto={56} ancho="100%" />
          <Esqueleto alto={56} ancho="100%" />
          <Esqueleto alto={56} ancho="100%" />
        </View>
      ) : liga.isError || !detalle ? (
        <View style={{ gap: 12 }}>
          <Vacio titulo={t("app_privadas_error_liga")} texto={t("app_privadas_reintentar_d")} />
          <Boton texto={t("system_error_reintentar")} onPress={() => liga.refetch()} />
        </View>
      ) : (
        <View>
          {miembros.map((m, indice) => {
            const expulsable = Boolean(detalle.es_dueno) && !m.es_yo;
            const desde = new Date(m.unido).toLocaleDateString(locale, {
              day: "numeric",
              month: "long",
              year: "numeric",
            });
            return (
              <View
                key={m.alias}
                style={[
                  styles.miembro,
                  indice > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                ]}
              >
                <View style={styles.miembroTexto}>
                  <Text style={[styles.miembroNombre, { color: color.ink }]}>
                    {m.es_yo ? `${m.alias} (${t("app_liga_privadas_tu_min")})` : m.alias}
                  </Text>
                  <Text style={[styles.miembroSub, { color: color.muted }]}>
                    {m.es_yo && detalle.es_dueno
                      ? t("app_liga_privadas_organizas")
                      : t("app_liga_privadas_desde", { fecha: desde })}
                  </Text>
                </View>
                {expulsable && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setAlias(m.alias)}
                    hitSlop={8}
                    style={({ pressed }) => [styles.expulsar, !ANDROID && pressed && styles.pulsado]}
                  >
                    <Text style={[styles.expulsarTexto, { color: color.bad }]}>{t("app_privadas_expulsar")}</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      )}
      {error && <Mensaje texto={error} />}

      <Hoja
        visible={alias !== null}
        titulo={t("app_liga_privadas_expulsar_t", { alias: alias ?? "" })}
        onCerrar={() => setAlias(null)}
      >
        <View style={{ gap: 12 }}>
          <Text style={[styles.confirmacion, { color: color.ink2 }]}>
            {t("app_liga_privadas_expulsar_d")}
          </Text>
          <BotonRojo
            texto={t("app_privadas_expulsar")}
            deshabilitado={expulsar.isPending}
            onPress={() => {
              if (!alias) return;
              expulsar.mutate(
                { id, alias },
                {
                  onSuccess: () => setAlias(null),
                  onError: (e) => {
                    setAlias(null);
                    setError(e.message);
                  },
                },
              );
            }}
          />
        </View>
      </Hoja>
    </PaginaDetalle>
  );
}

/** Cómo se compara el grupo: tres párrafos en `.lec` (maqueta HOJ.compara). */
export function HojaComoCompara() {
  const t = useTranslations();
  const { color } = useTema();
  const parrafos = [
    "app_liga_privadas_compara_p1",
    "app_liga_privadas_compara_p2",
    "app_liga_privadas_compara_p3",
  ] as const;
  return (
    <PaginaDetalle hoja titulo={t("app_liga_privadas_compara_t")}>
      <View style={styles.lectura}>
        {parrafos.map((clave) => (
          <Text key={clave} style={[styles.parrafo, { color: color.ink2 }]}>{t(clave)}</Text>
        ))}
      </View>
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  miembro: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  miembroTexto: { flex: 1, minWidth: 0 },
  miembroNombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  miembroSub: { fontSize: 15, lineHeight: 20 },
  expulsar: { minHeight: 44, justifyContent: "center", paddingLeft: 8 },
  expulsarTexto: { fontSize: 15, fontWeight: "600" },
  confirmacion: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  lectura: { gap: 12, paddingBottom: 12 },
  parrafo: { fontSize: 17, lineHeight: 25 },
  pulsado: { opacity: 0.7 },
});
