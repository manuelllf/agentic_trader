import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { useBuscarUniverso, usePorQue } from "../consultas/crear";
import type { EmpresaBusqueda, EmpresaElegida, Receta } from "../modelo/tipos";

type Props = {
  receta: Receta;
  elegidas: EmpresaElegida[];
};

/** Buscador «¿Y otra empresa?» al final del Estudio (maqueta `busca`). */
export function BloqueBuscaEmpresa({ receta, elegidas }: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const [texto, setTexto] = useState("");
  const [consulta, setConsulta] = useState("");
  const [foco, setFoco] = useState(false);
  const [motivos, setMotivos] = useState<Record<string, string>>({});
  const [cargandoTicker, setCargandoTicker] = useState<string | null>(null);

  const resultados = useBuscarUniverso(consulta);
  const porQue = usePorQue();

  useEffect(() => {
    const espera = setTimeout(() => setConsulta(texto.trim()), 200);
    return () => clearTimeout(espera);
  }, [texto]);

  const consultar = (emp: EmpresaBusqueda) => {
    if (elegidas.some((e) => e.ticker === emp.ticker)) return;
    setCargandoTicker(emp.ticker);
    porQue.mutate(
      { receta, ticker: emp.ticker },
      {
        onSuccess: (explicacion) => {
          setMotivos((prev) => ({ ...prev, [emp.ticker]: explicacion }));
          setCargandoTicker(null);
        },
        onError: () => setCargandoTicker(null),
      },
    );
  };

  const lista = (resultados.data ?? []).slice(0, 4);

  return (
    <View style={styles.bloque}>
      <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
        {t("app_crear_y_otra")}
      </Text>
      <TextInput
        value={texto}
        onChangeText={setTexto}
        onFocus={() => setFoco(true)}
        onBlur={() => setFoco(false)}
        autoCorrect={false}
        maxLength={60}
        placeholder={t("app_crear_nombre_o_ticker")}
        placeholderTextColor={color.muted}
        accessibilityLabel={t("app_crear_nombre_o_ticker")}
        style={[
          styles.campo,
          {
            color: color.ink,
            backgroundColor: color.surface2,
            borderColor: foco ? color.accent : "transparent",
          },
        ]}
      />
      {consulta.length > 0 ? (
        resultados.isPending ? (
          <ActivityIndicator color={color.muted} style={{ paddingVertical: 14 }} />
        ) : lista.length === 0 ? (
          <Text style={[styles.vacio, { color: color.muted }]}>{t("app_crear_no_encontramos")}</Text>
        ) : (
          <View style={styles.lista}>
            {lista.map((emp, idx) => {
              const nombre = emp.corto ?? emp.nombre ?? emp.ticker;
              const yaEntra = elegidas.some((e) => e.ticker === emp.ticker);
              const motivo = motivos[emp.ticker];
              return (
                <Pressable
                  key={emp.ticker}
                  accessibilityRole="button"
                  onPress={() => consultar(emp)}
                  style={({ pressed }) => [
                    styles.fila,
                    idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.nombre, { color: color.ink }]}>{nombre}</Text>
                    <Text style={[styles.sub, { color: color.muted }]}>
                      {yaEntra ? t("app_crear_ya_en_cartera") : motivo ?? emp.ticker}
                    </Text>
                  </View>
                  {cargandoTicker === emp.ticker ? <ActivityIndicator size="small" color={color.muted} /> : null}
                </Pressable>
              );
            })}
          </View>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { marginTop: 28 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2, marginBottom: 8 },
  campo: { minHeight: 50, borderRadius: 14, paddingHorizontal: 14, fontSize: 17, borderWidth: 1.5 },
  vacio: { fontSize: 15, marginTop: 10 },
  lista: { marginTop: 4 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 58, paddingVertical: 8 },
  nombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  sub: { fontSize: 15, lineHeight: 20 },
});
