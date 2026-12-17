import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { useAsistentesConectados, useRecursoMcp } from "../consultas/asistentes";
import {
  ORDEN_PROVEEDORES,
  PROVEEDORES,
  nombreAsistente,
  proveedorPorNombre,
  unirNombres,
  type ProveedorId,
} from "../modelo/asistentes";
import { IconoVennett, MarcaProveedor } from "./MarcasAsistentes";

const ANDROID = Platform.OS === "android";

/** Bloque destacado de asistentes bajo el perfil; solo con el recurso MCP encendido en la web. */
export function BloqueAsistentes() {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const { color } = useTema();
  const recurso = useRecursoMcp();
  const conectadosQuery = useAsistentesConectados(recurso.data === true);
  if (recurso.data !== true) return null;

  const conectados = conectadosQuery.data ?? [];
  const n = conectados.length;
  const proveedoresConectados = new Set<ProveedorId>();
  const nombres: string[] = [];
  for (const asistente of conectados) {
    const prov = proveedorPorNombre(asistente.nombre);
    if (prov) proveedoresConectados.add(prov);
    nombres.push(nombreAsistente(asistente, prov ? PROVEEDORES[prov].nombre : t("app_cuenta_asistentes_sin_nombre")));
  }

  const titulo =
    n === 0
      ? t("app_cuenta_asistentes_hero_titulo")
      : n === 1
        ? t("app_cuenta_asistentes_hero_uno")
        : t("app_cuenta_asistentes_hero_varios", { count: String(n) });
  const sub = n === 0 ? t("app_cuenta_asistentes_hero_sub") : unirNombres(nombres, locale);
  const cta = n === 0 ? t("app_cuenta_asistentes_hero_conectar") : t("app_cuenta_asistentes_hero_gestionar");

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push("/cuenta/asistentes")}
      android_ripple={ANDROID ? { color: color.accentBg, borderless: false } : undefined}
      style={({ pressed }) => [
        styles.hero,
        { backgroundColor: color.surface, borderColor: color.accent },
        !ANDROID && pressed && { backgroundColor: color.surface2 },
      ]}
    >
      <View style={styles.fila}>
        <IconoVennett />
        <View style={styles.pila}>
          {ORDEN_PROVEEDORES.map((id) => (
            <MarcaProveedor key={id} proveedor={id} circulo apagada={n > 0 && !proveedoresConectados.has(id)} />
          ))}
        </View>
      </View>
      <Text style={[styles.titulo, { color: color.ink }]}>{titulo}</Text>
      <Text style={[styles.sub, { color: color.muted }]}>{sub}</Text>
      <Text style={[styles.cta, { color: color.accent }]}>{`${cta} ›`}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: {
    marginTop: 20,
    padding: 16,
    borderRadius: Platform.OS === "android" ? 20 : 18,
    borderWidth: 1.5,
  },
  fila: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  pila: { flexDirection: "row", paddingLeft: 8 },
  titulo: { fontSize: 19, lineHeight: 24, fontWeight: "600", letterSpacing: -0.19, marginTop: 14 },
  sub: { fontSize: 14, lineHeight: 19, marginTop: 2 },
  cta: { fontSize: 16, lineHeight: 21, fontWeight: "600", marginTop: 12 },
});
