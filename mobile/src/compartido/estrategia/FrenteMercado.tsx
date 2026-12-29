import { StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { cifra, cifraFija, porcentajeSimple } from "./numeros";

export type PerfilCartera = {
  cartera: Record<string, string | number | null>;
  mercado: Record<string, string | number | null>;
  sectores: { sector: string | null; peso: number; cuota_mercado: number }[];
};

type Idioma = "es" | "en";

const METRICAS = ["per", "margen_operativo", "crecimiento", "dividendo_medio", "beta"] as const;

type Props = {
  perfil: PerfilCartera | null | undefined;
  sectores: Record<string, string>;
};

/** Comparativa «Frente al mercado» en superficie tonal (maqueta `.gr`): en Crear y en la ficha. */
export function FrenteMercado({ perfil, sectores }: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  if (!perfil) return null;

  const formato = (valor: string | number | null | undefined, clave: string) => {
    // Un PER desconocido se dice tal cual, no en blanco ni como 0,0x.
    if (clave === "per" && (valor === null || valor === undefined || valor === "")) {
      return idioma === "en" ? "n/a" : "n/d";
    }
    if (valor === null || valor === undefined || valor === "") return "";
    const n = Number(valor);
    if (Number.isNaN(n)) return "";
    if (clave === "per" && n > 0 && n < 1) return idioma === "en" ? "n/a" : "n/d";
    if (clave === "per") return cifra(Number(n.toFixed(1)), idioma);
    if (clave === "beta") return cifraFija(n, 2, idioma);
    return porcentajeSimple(n, idioma);
  };

  return (
    <View style={styles.bloque}>
      <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
        {t("app_crear_frente_mercado")}
      </Text>
      <View style={[styles.tarjeta, { backgroundColor: color.surface }]}>
        <View style={styles.cabecera}>
          <Text style={{ flex: 1 }} />
          <Text style={[styles.col, { color: color.muted }]}>{t("app_crear_tu_cartera")}</Text>
          <Text style={[styles.col, { color: color.muted }]}>{t("app_crear_mercado")}</Text>
        </View>
        {METRICAS.map((k) => (
          <View key={k} style={[styles.fila, { borderTopColor: color.line }]}>
            <Text style={[styles.etiqueta, { color: color.ink2 }]}>{t(`builder_cartera_${k}`)}</Text>
            <Text style={[styles.col, styles.valorPropio, { color: color.ink }]}>
              {formato(perfil.cartera[k], k)}
            </Text>
            <Text style={[styles.col, { color: color.muted }]}>
              {formato(perfil.mercado[k], k)}
            </Text>
          </View>
        ))}
        {perfil.sectores?.filter((x) => x.peso > 0).map((s) => (
          <View key={s.sector ?? "sin"} style={[styles.fila, { borderTopColor: color.line }]}>
            <Text numberOfLines={1} style={[styles.etiqueta, { color: color.ink2 }]}>
              {s.sector ? (sectores[s.sector] ?? s.sector) : t("builder_no_sector")}
            </Text>
            <View style={[styles.riel, { backgroundColor: color.surface2 }]}>
              <View style={{ width: `${Math.min(100, Math.max(0, s.peso))}%`, height: 6, borderRadius: 3, backgroundColor: color.accent }} />
              <View style={[styles.marcaMercado, { left: `${Math.min(100, Math.max(0, s.cuota_mercado))}%`, backgroundColor: color.ink }]} />
            </View>
            <Text style={[styles.col, styles.valorPropio, { color: color.ink }]}>
              {porcentajeSimple(s.peso, idioma)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { marginTop: 28 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2, marginBottom: 8 },
  tarjeta: { borderRadius: 14, paddingHorizontal: 16 },
  cabecera: { flexDirection: "row", alignItems: "center", minHeight: 36, gap: 8 },
  fila: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: 8, borderTopWidth: StyleSheet.hairlineWidth },
  etiqueta: { flex: 1, fontSize: 16 },
  col: { width: 84, textAlign: "right", fontSize: 15, fontVariant: ["tabular-nums"] },
  valorPropio: { fontWeight: "600" },
  riel: { width: 84, height: 6, borderRadius: 3, justifyContent: "center" },
  marcaMercado: { position: "absolute", top: -3, width: 2, height: 12 },
});
