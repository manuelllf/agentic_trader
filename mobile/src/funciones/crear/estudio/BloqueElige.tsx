import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { prioridadDe } from "@/compartido/estrategia/frase";
import { useTema } from "@/compartido/tema/useTema";
import { opcionesNEmpresas } from "../modelo/cartera";
import { PESO_PREGUNTA } from "../modelo/receta";
import type { Catalogo, ReglaElegida } from "../modelo/tipos";

type Props = {
  catalogo: Catalogo;
  reglas: ReglaElegida[];
  nEmpresas: number;
  reparto: string;
  maxPorSector: number;
  cadaDia1: "revisar" | "mantener";
  pesos: Record<string, number>;
  alCambiar: (cambios: {
    n_empresas?: number;
    reparto?: string;
    max_por_sector?: number;
    cadaDia1?: "revisar" | "mantener";
    pesos?: Record<string, number>;
  }) => void;
  alAjustarPrioridad: () => void;
};

const PRESETS_FILA = [
  { clave: "equilibrado", texto: "app_crear_elige_ninguna" },
  { clave: "negocio", texto: "app_crear_elige_negocio" },
  { clave: "precio", texto: "app_crear_elige_precio" },
  { clave: "solidez", texto: "app_crear_elige_solidez" },
] as const;

/** Bloque «Elige cómo formar la cartera» con cinco filas en línea y la opción elegida subrayada (maqueta `.el`). */
export function BloqueElige({
  catalogo,
  reglas,
  nEmpresas,
  reparto,
  maxPorSector,
  cadaDia1,
  pesos,
  alCambiar,
  alAjustarPrioridad,
}: Props) {
  const t = useTranslations();
  const { color } = useTema();

  const opcionesN = opcionesNEmpresas(catalogo.n_empresas, reglas, catalogo.reglas, nEmpresas);
  const opcionesReparto = catalogo.repartos.length > 0 ? catalogo.repartos : ["igual", "nota"];
  // Como la maqueta: sin límite, 1, 2 o 3. Un valor antiguo mayor sigue saliendo para no perderlo.
  const opcionesSector = [...new Set([0, 1, 2, 3, maxPorSector])];
  const prioridad = prioridadDe(pesos);

  return (
    <View style={styles.bloque}>
      <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
        {t("app_crear_elige_titulo")}
      </Text>

      <FilaOpciones
        etiqueta={t("app_crear_elige_empresas")}
        valor={String(nEmpresas)}
        opciones={opcionesN.map((n) => ({ clave: String(n), texto: String(n) }))}
        alElegir={(v) => alCambiar({ n_empresas: Number(v) })}
      />

      <FilaOpciones
        etiqueta={t("app_crear_elige_peso")}
        valor={reparto}
        opciones={opcionesReparto.map((r) => ({
          clave: r,
          texto: r === "igual" ? t("app_crear_elige_igual") : t("app_crear_elige_nota"),
        }))}
        alElegir={(v) => alCambiar({ reparto: v })}
      />

      <FilaOpciones
        etiqueta={t("app_crear_elige_por_sector")}
        valor={String(maxPorSector)}
        opciones={opcionesSector.map((n) => ({
          clave: String(n),
          texto: n === 0 ? t("app_crear_elige_sin_limite") : String(n),
        }))}
        alElegir={(v) => alCambiar({ max_por_sector: Number(v) })}
      />

      <FilaOpciones
        etiqueta={t("app_crear_elige_cada_mes")}
        valor={cadaDia1}
        opciones={[
          { clave: "revisar", texto: t("app_crear_elige_revisar") },
          { clave: "mantener", texto: t("app_crear_elige_mantener") },
        ]}
        alElegir={(v) => alCambiar({ cadaDia1: v as "revisar" | "mantener" })}
      />

      <FilaOpciones
        etiqueta={t("app_crear_elige_prioridad")}
        valor={prioridad ?? ""}
        opciones={PRESETS_FILA.filter((p) => catalogo.presets[p.clave]).map((p) => ({
          clave: p.clave,
          texto: t(p.texto),
        }))}
        alElegir={(clave) => {
          const preset = catalogo.presets[clave];
          if (preset) alCambiar({ pesos: { ...preset, [PESO_PREGUNTA]: 0 } });
        }}
      />

      <Pressable
        accessibilityRole="button"
        onPress={alAjustarPrioridad}
        style={({ pressed }) => [styles.enlace, pressed && { opacity: 0.7 }]}
      >
        <Text style={[styles.enlaceTexto, { color: color.accent }]}>
          {t(prioridad ? "app_crear_ajustar_prioridad" : "app_crear_prioridad_medida")}
        </Text>
      </Pressable>
    </View>
  );
}

function FilaOpciones({
  etiqueta,
  valor,
  opciones,
  alElegir,
}: {
  etiqueta: string;
  valor: string;
  opciones: { clave: string; texto: string }[];
  alElegir: (clave: string) => void;
}) {
  const { color } = useTema();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={etiqueta} style={[styles.fila, { borderBottomColor: color.line }]}>
      <Text style={[styles.etiqueta, { color: color.muted }]}>{etiqueta}</Text>
      <View style={styles.opciones}>
        {opciones.map((o) => {
          const activa = o.clave === valor;
          return (
            <Pressable
              key={o.clave}
              accessibilityRole="radio"
              accessibilityState={{ checked: activa }}
              onPress={() => alElegir(o.clave)}
              style={({ pressed }) => [styles.opcionBtn, pressed && { opacity: 0.65 }]}
            >
              <View style={[styles.subrayado, { borderBottomColor: activa ? color.accent : "transparent" }]}>
                <Text style={[styles.opcionTexto, { color: activa ? color.ink : color.muted, fontWeight: activa ? "700" : "400" }]}>
                  {o.texto}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { marginTop: 24 },
  titulo: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2, marginBottom: 4 },
  fila: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, minHeight: 50, borderBottomWidth: StyleSheet.hairlineWidth },
  etiqueta: { fontSize: 16 },
  opciones: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", marginRight: -6 },
  opcionBtn: { minWidth: 36, minHeight: 48, paddingHorizontal: 6, justifyContent: "center", alignItems: "center" },
  subrayado: { paddingBottom: 3, borderBottomWidth: 2.5 },
  opcionTexto: { fontSize: 16, fontVariant: ["tabular-nums"] },
  enlace: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start", marginTop: 2 },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
});
