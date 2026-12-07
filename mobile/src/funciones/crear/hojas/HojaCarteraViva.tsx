import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Hoja } from "@/compartido/ui/Hoja";
import { porcentajeSimple, type Idioma } from "../modelo/receta";
import type { EmpresaElegida, PreviewSeleccion } from "../modelo/tipos";

type Props = {
  visible: boolean;
  previa: PreviewSeleccion | null;
  sectores: Record<string, string>;
  nEmpresas: number;
  alAbrirEmpresa: (empresa: EmpresaElegida) => void;
  alCerrar: () => void;
};

/** Hoja «Tu cartera hoy» desde la barra inferior (maqueta HOJ.viva). */
export function HojaCarteraViva({ visible, previa, sectores, nEmpresas, alAbrirEmpresa, alCerrar }: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const elegidas = previa?.elegidas ?? [];
  const huecos = elegidas.length > 0 ? Math.max(0, nEmpresas - elegidas.length) : 0;

  return (
    <Hoja visible={visible} titulo={t("app_crear_dock_sub")} onCerrar={alCerrar}>
      <View style={{ gap: 10 }}>
        {elegidas.length === 0 ? (
          <Text style={[styles.frase, { color: color.ink2 }]}>{t("builder_cartera_viva_vacia")}</Text>
        ) : (
          <View>
            {elegidas.map((e, idx) => {
              const nombre = e.corto ?? e.nombre ?? e.ticker;
              const sector = e.sector ? (sectores[e.sector] ?? e.sector) : t("builder_no_sector");
              const sub = e.nota != null ? t("app_crear_nota_de", { sector, nota: Math.round(e.nota) }) : sector;
              return (
                <Pressable
                  key={e.ticker}
                  accessibilityRole="button"
                  onPress={() => {
                    alCerrar();
                    setTimeout(() => alAbrirEmpresa(e), 0);
                  }}
                  style={({ pressed }) => [
                    styles.fila,
                    idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.nombre, { color: color.ink }]}>{nombre}</Text>
                    <Text style={[styles.sub, { color: color.muted }]}>{sub}</Text>
                  </View>
                  <Text style={[styles.peso, { color: color.muted }]}>{porcentajeSimple(e.peso, idioma, 1)}</Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {huecos > 0 ? (
          <Text style={[styles.sub, { color: color.muted }]}>
            {t("app_crear_huecos_en_caja", { count: huecos })}
          </Text>
        ) : null}

        <Text style={[styles.mini, { color: color.muted }]}>{t("app_crear_cartera_pie")}</Text>
      </View>
    </Hoja>
  );
}

const styles = StyleSheet.create({
  frase: { fontSize: 17, lineHeight: 24 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 58, paddingVertical: 8 },
  nombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  sub: { fontSize: 15, lineHeight: 20 },
  peso: { fontSize: 16, fontVariant: ["tabular-nums"] },
  mini: { fontSize: 13, lineHeight: 18 },
});
