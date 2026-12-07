import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Campo } from "@/compartido/ui/Campo";
import { HojaAcciones } from "@/compartido/ui/HojaAcciones";
import { Lista } from "@/compartido/ui/Lista";
import { Fila } from "@/compartido/ui/Fila";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { useCrearLiga, useExpulsar, useLiga, useUnirseLiga } from "../consultas/ligas";
import type { Miembro } from "../modelo/ranking";

// Letras y cifras del código de invitación: sin I, O, 0 ni 1, como en el servidor.
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LONGITUD_CODIGO = 8;

function codigoLimpio(valor: string): string {
  return valor.toUpperCase().split("").filter((c) => ALFABETO.includes(c)).join("").slice(0, LONGITUD_CODIGO);
}

/** Unirme a una liga con su código (hoja). Al entrar, se abre la liga. */
export function HojaUnirme() {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const unirse = useUnirseLiga();
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);

  const enviar = () => unirse.mutate(codigo, {
    onSuccess: (liga) => {
      router.replace(`/privadas/${liga.id}`);
    },
    onError: (e) => setError(e.message),
  });

  return (
    <PaginaDetalle
      hoja
      titulo={t("app_privadas_unirme_t")}
      accion={{ texto: t("app_privadas_unirme_si"), onPress: enviar, desactivada: unirse.isPending || codigo.length !== LONGITUD_CODIGO }}
    >
      <Campo
        value={codigo}
        onChangeText={(v) => { setCodigo(codigoLimpio(v)); setError(null); }}
        maxLength={LONGITUD_CODIGO}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder={t("app_privadas_codigo")}
        accessibilityLabel={t("app_privadas_codigo")}
      />
      {error && <Mensaje texto={error} />}
      <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18, paddingHorizontal: 4, marginTop: -8 }}>{t("app_privadas_unirme_d")}</Text>
    </PaginaDetalle>
  );
}

/** Crear una liga privada (hoja, solo para cuentas que pueden). Al crearla, se abre. */
export function HojaCrearLiga() {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const crear = useCrearLiga();
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState<string | null>(null);

  const enviar = () => {
    const limpio = nombre.trim();
    if (!limpio) return;
    crear.mutate(limpio, {
      onSuccess: (liga) => {
        router.replace(`/privadas/${liga.id}`);
      },
      onError: (e) => setError(e.message),
    });
  };

  return (
    <PaginaDetalle
      hoja
      titulo={t("app_privadas_crear_t")}
      accion={{ texto: t("app_privadas_crear_si"), onPress: enviar, desactivada: crear.isPending || !nombre.trim() }}
    >
      <Campo
        value={nombre}
        onChangeText={(v) => { setNombre(v); setError(null); }}
        maxLength={40}
        autoCorrect={false}
        placeholder={t("app_privadas_crear_ph")}
        accessibilityLabel={t("app_privadas_crear_nombre")}
      />
      {error && <Mensaje texto={error} />}
      <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18, paddingHorizontal: 4, marginTop: -8 }}>{t("app_privadas_crear_d")}</Text>
    </PaginaDetalle>
  );
}

/** Miembros de la liga. Quien organiza puede expulsar a cualquiera menos a sí mismo. */
export function HojaMiembros({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const sesion = useSesion();
  const liga = useLiga(id, sesion.estado === "dentro");
  const expulsar = useExpulsar();
  const [alias, setAlias] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const detalle = liga.data;
  const miembros = (detalle?.miembros ?? []) as unknown as Miembro[];

  return (
    <PaginaDetalle hoja titulo={t("app_privadas_miembros")}>
      <Lista>
        {miembros.map((m) => {
          const expulsable = !!detalle?.es_dueno && !m.es_yo;
          const desde = new Date(m.unido).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
          return (
            <Fila
              key={m.alias}
              fuerte
              inicio={
                // Monograma gris, como en la maqueta de miembros.
                <View style={styles.mono}><Text style={styles.monoLetra}>{m.alias.charAt(0).toUpperCase()}</Text></View>
              }
              titulo={m.alias + (m.es_yo ? ` (${t("app_privadas_tu")})` : "")}
              subtitulo={m.es_yo && detalle?.es_dueno ? t("app_privadas_organizas") : t("app_privadas_desde", { fecha: desde })}
              final={expulsable ? (
                <Pressable accessibilityRole="button" onPress={() => setAlias(m.alias)} style={[styles.expulsar, { backgroundColor: color.badBg }]}>
                  <Text style={{ color: color.bad, fontSize: 15, fontWeight: "600" }}>{t("app_privadas_expulsar")}</Text>
                </Pressable>
              ) : undefined}
            />
          );
        })}
      </Lista>
      {error && <Mensaje texto={error} />}

      <HojaAcciones
        visible={alias !== null}
        titulo={t("app_privadas_expulsar_t", { alias: alias ?? "" })}
        descripcion={t("app_privadas_expulsar_d", { nombre: detalle?.nombre ?? "" })}
        acciones={[{
          texto: t("app_privadas_expulsar"),
          destructiva: true,
          onPress: () => {
            if (alias) expulsar.mutate({ id, alias }, { onError: (e) => setError(e.message) });
          },
        }]}
        onCerrar={() => setAlias(null)}
      />
    </PaginaDetalle>
  );
}

/** Cómo se compara el grupo: una hoja de texto. */
export function HojaComoCompara() {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const parrafos = ["app_privadas_metodo_respuesta", "app_privadas_metodo_acumulado", "app_privadas_metodo_comparar"];
  return (
    <PaginaDetalle hoja titulo={t("app_privadas_metodo_t")}>
      {parrafos.map((clave) => (
        <Text key={clave} style={{ color: color.ink2, fontSize: medidas.infoSize + 1, lineHeight: 22 }}>{t(clave)}</Text>
      ))}
      <View style={styles.espacio} />
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  espacio: { height: 12 },
  mono: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: "#8E8E93" },
  monoLetra: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
  expulsar: { minHeight: 32, paddingHorizontal: 12, borderRadius: 8, justifyContent: "center" },
});
