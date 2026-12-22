import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocale } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { celdasMes, desplazarMes, fechaEsValida } from "../modelo/seguimiento";

export type PropsSelectorFecha = {
  etiqueta: string;
  texto: string;
  valor: string;
  hoy: string;
  alCambiar: (ymd: string) => void;
  deshabilitado?: boolean;
};

// El Host de @expo/ui no compone dentro del modal: el calendario es propio, en RN.
export function SelectorFecha({ etiqueta, texto, valor, hoy, alCambiar, deshabilitado = false }: PropsSelectorFecha) {
  const { color } = useTema();
  const locale = useLocale() === "en" ? "en" : "es";
  const [abierto, setAbierto] = useState(false);
  const [mesVisible, setMesVisible] = useState<string | null>(null);

  const ancla = fechaEsValida(valor) ? valor : hoy;
  const mes = abierto ? (mesVisible ?? ancla) : ancla;
  const celdas = useMemo(() => celdasMes(mes), [mes]);
  const tituloMes = useMemo(() => {
    const fecha = new Date(`${mes}T00:00:00Z`);
    if (Number.isNaN(fecha.getTime())) return "";
    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-ES", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(fecha);
  }, [mes, locale]);
  const diasSemana = useMemo(() => {
    const formato = new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-ES", {
      weekday: "narrow",
      timeZone: "UTC",
    });
    // Lunes 2026-01-05 a domingo 2026-01-11 como base de abreviaturas.
    return Array.from({ length: 7 }, (_, i) =>
      formato.format(new Date(Date.UTC(2026, 0, 5 + i))).toUpperCase(),
    );
  }, [locale]);

  const limiteMes = hoy.slice(0, 7);
  const puedeAtras = mes.slice(0, 7) > "1970-01";
  const puedeAdelante = mes.slice(0, 7) < limiteMes;

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${etiqueta}: ${texto}`}
        accessibilityState={{ disabled: deshabilitado, expanded: abierto }}
        disabled={deshabilitado}
        onPress={() => {
          setMesVisible(null);
          setAbierto((v) => !v);
        }}
        style={({ pressed }) => [styles.fila, pressed && styles.pulsada, deshabilitado && styles.deshabilitada]}
      >
        <Text style={[styles.etiqueta, { color: color.ink }]}>{etiqueta}</Text>
        <View style={styles.valor}>
          <Text style={[styles.texto, { color: color.ink }]}>{texto}</Text>
          <Text style={[styles.chev, { color: color.muted }]}>›</Text>
        </View>
      </Pressable>
      {abierto && !deshabilitado ? (
        <View style={styles.calendario}>
          <View style={styles.cabeceraMes}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="‹"
              disabled={!puedeAtras}
              onPress={() => setMesVisible(desplazarMes(mes, -1))}
              style={({ pressed }) => [styles.flecha, pressed && styles.pulsada, !puedeAtras && styles.deshabilitada]}
            >
              <Text style={[styles.flechaTexto, { color: color.ink }]}>‹</Text>
            </Pressable>
            <Text style={[styles.tituloMes, { color: color.ink }]}>{tituloMes}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="›"
              disabled={!puedeAdelante}
              onPress={() => setMesVisible(desplazarMes(mes, 1))}
              style={({ pressed }) => [styles.flecha, pressed && styles.pulsada, !puedeAdelante && styles.deshabilitada]}
            >
              <Text style={[styles.flechaTexto, { color: color.ink }]}>›</Text>
            </Pressable>
          </View>
          <View style={styles.semana}>
            {diasSemana.map((dia, i) => (
              <Text key={i} style={[styles.diaSemana, { color: color.muted }]}>
                {dia}
              </Text>
            ))}
          </View>
          <View style={styles.rejilla}>
            {celdas.map((ymd, i) => {
              if (!ymd) return <View key={i} style={styles.celda} />;
              const futura = ymd > hoy;
              const elegida = ymd === valor;
              return (
                <Pressable
                  key={ymd}
                  accessibilityRole="button"
                  accessibilityLabel={ymd}
                  accessibilityState={{ disabled: futura, selected: elegida }}
                  disabled={futura}
                  onPress={() => {
                    alCambiar(ymd);
                    setAbierto(false);
                  }}
                  style={({ pressed }) => [
                    styles.celda,
                    pressed && !futura && styles.pulsada,
                    futura && styles.deshabilitada,
                  ]}
                >
                  <View style={[styles.diaCirculo, elegida && { backgroundColor: color.accent }]}>
                    <Text
                      style={[
                        styles.diaTexto,
                        { color: elegida ? "#FFFFFF" : futura ? color.muted : color.ink },
                      ]}
                    >
                      {Number(ymd.slice(8, 10))}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 4 },
  etiqueta: { fontSize: 16, lineHeight: 21, flexShrink: 0 },
  valor: { flexDirection: "row", alignItems: "center", gap: 6 },
  texto: { fontSize: 16, lineHeight: 21, fontVariant: ["tabular-nums"] },
  chev: { fontSize: 22, lineHeight: 22, width: 16, textAlign: "center" },
  pulsada: { opacity: 0.65 },
  deshabilitada: { opacity: 0.4 },
  calendario: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 12 },
  cabeceraMes: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  flecha: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  flechaTexto: { fontSize: 24, lineHeight: 24 },
  tituloMes: { fontSize: 16, lineHeight: 21, fontWeight: "600", textTransform: "capitalize" },
  semana: { flexDirection: "row" },
  diaSemana: { flex: 1, textAlign: "center", fontSize: 12, lineHeight: 16, paddingVertical: 4 },
  rejilla: { flexDirection: "row", flexWrap: "wrap" },
  celda: { width: "14.2857%", height: 44, alignItems: "center", justifyContent: "center" },
  diaCirculo: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  diaTexto: { fontSize: 15, lineHeight: 20, fontVariant: ["tabular-nums"] },
});
