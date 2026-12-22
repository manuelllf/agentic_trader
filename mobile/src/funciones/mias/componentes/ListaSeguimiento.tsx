import { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { Pildora } from "@/compartido/ui/Pildora";
import { useResumenSeguimiento } from "../consultas/seguimiento";
import {
  dolares,
  filasSeguimiento,
  parsearPct,
  tonoPct,
  type FilaSeguimiento,
} from "../modelo/seguimiento";

// Mismos trazos que la baldosa web: carpeta para la cartera y marcador para la lista.
const TRAZO_CARPETA = ["M3.5 8.5h17v10a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-10Z", "M8 8.5V6.5A1.5 1.5 0 0 1 9.5 5h5A1.5 1.5 0 0 1 16 6.5v2", "M3.5 13h17"];
const TRAZO_LISTA = ["M7 4.5h10a1 1 0 0 1 1 1V20l-6-4-6 4V5.5a1 1 0 0 1 1-1Z"];
const TRAZO_IMPORTAR = ["M12 4v10M8 10.5l4 4 4-4M4.5 19.5h15"];

export function Baldosa({ tipo, tamano = 34 }: { tipo: "cartera" | "lista" | "importar"; tamano?: number }) {
  const { color } = useTema();
  const sobreAcento = tipo !== "lista";
  const trazos = tipo === "lista" ? TRAZO_LISTA : tipo === "importar" ? TRAZO_IMPORTAR : TRAZO_CARPETA;
  return (
    <View
      style={[
        styles.baldosa,
        { width: tamano, height: tamano, borderRadius: Math.round(tamano * 0.26) },
        sobreAcento
          ? { backgroundColor: color.accent }
          : { backgroundColor: color.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line2 },
      ]}
    >
      <Svg width={Math.round(tamano * 0.56)} height={Math.round(tamano * 0.56)} viewBox="0 0 24 24">
        {trazos.map((d) => (
          <Path
            key={d}
            d={d}
            fill="none"
            stroke={sobreAcento ? color.btnInk : color.ink}
            strokeWidth={1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </Svg>
    </View>
  );
}

function FilaListaSeguimiento({ fila, alPulsar }: { fila: FilaSeguimiento; alPulsar: (fila: FilaSeguimiento) => void }) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();

  const subtitulo =
    fila.tipo === "cartera"
      ? t("seguimiento_empresas_valor", {
          count: fila.empresas,
          valor: dolares(Number(fila.valor), locale),
        })
      : t("seguimiento_empresas", { count: fila.empresas });
  const dif = fila.tipo === "cartera" ? parsearPct(fila.dif) : null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={fila.nombre}
      onPress={() => alPulsar(fila)}
      style={({ pressed }) => [styles.fila, pressed && styles.filaPulsada]}
    >
      <Baldosa tipo={fila.tipo} />
      <View style={styles.textos}>
        <Text numberOfLines={1} style={[styles.nombre, { color: color.ink }]}>
          {fila.nombre}
        </Text>
        <Text numberOfLines={1} style={[styles.subtitulo, { color: color.muted }]}>
          {subtitulo}
        </Text>
      </View>
      {dif !== null ? (
        <Pildora solida tono={tonoPct(dif)} texto={t("seguimiento_pp", { valor: signo(dif, 1, locale) })} />
      ) : (
        <View style={styles.huecoPildora} />
      )}
    </Pressable>
  );
}

function EsqueletoLista() {
  return (
    <View style={styles.esqueleto} accessibilityElementsHidden>
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.filaEsqueleto}>
          <Esqueleto alto={34} ancho={34} radio={9} />
          <View style={styles.textos}>
            <Esqueleto alto={20} ancho="55%" radio={7} />
            <Esqueleto alto={15} ancho="38%" radio={6} />
          </View>
          <Esqueleto alto={32} ancho={70} radio={8} />
        </View>
      ))}
    </View>
  );
}

/** Lista única de Seguimiento: carteras primero y listas después, sin cabeceras de grupo. */
export function ListaSeguimiento({ activa, onCrear }: { activa: boolean; onCrear?: () => void }) {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const [refrescando, setRefrescando] = useState(false);
  const resumen = useResumenSeguimiento(activa);
  const filas = useMemo(() => filasSeguimiento(resumen.data), [resumen.data]);

  const alRefrescar = async () => {
    setRefrescando(true);
    try {
      await resumen.refetch();
    } finally {
      setRefrescando(false);
    }
  };

  if (resumen.isPending) {
    return <EsqueletoLista />;
  }

  if (resumen.isError) {
    return (
      <View style={styles.estado}>
        <Text style={[styles.tituloError, { color: color.ink }]}>{t("seguimiento_error_cargar")}</Text>
        <View style={styles.espacioBoton}>
          <Boton texto={t("seguimiento_reintentar")} onPress={() => void resumen.refetch()} />
        </View>
      </View>
    );
  }

  if (filas.length === 0) {
    return (
      <View style={styles.estado}>
        <Text style={[styles.tituloVacio, { color: color.ink }]}>{t("seguimiento_vacia_t")}</Text>
        <Text style={[styles.textoVacio, { color: color.ink2 }]}>{t("seguimiento_vacia_d")}</Text>
        {onCrear ? (
          <View style={styles.espacioBoton}>
            <Boton texto={t("seguimiento_vacia_boton")} onPress={onCrear} />
          </View>
        ) : null}
      </View>
    );
  }

  const hora = resumen.data?.hora_consulta ?? "";

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scroll}
      refreshControl={<RefreshControl refreshing={refrescando} onRefresh={() => void alRefrescar()} tintColor={color.accent} />}
    >
      <View style={styles.lista}>
        {filas.map((fila, i) => (
          <View key={`${fila.tipo}-${fila.id}`}>
            {i > 0 ? <View style={[styles.separador, { backgroundColor: color.line }]} /> : null}
            <FilaListaSeguimiento
              fila={fila}
              alPulsar={(f) =>
                router.push(
                  f.tipo === "cartera"
                    ? ({ pathname: "/seguimiento/cartera/[id]", params: { id: f.id } } as never)
                    : ({ pathname: "/seguimiento/lista/[id]", params: { id: f.id } } as never),
                )
              }
            />
          </View>
        ))}
      </View>
      {hora ? (
        <Text style={[styles.pie, { color: color.muted }]}>{t("seguimiento_pie_vivo_hora", { hora })}</Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingTop: 14, paddingBottom: 16 },
  lista: { marginHorizontal: 16 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 66, paddingVertical: 8 },
  filaPulsada: { opacity: 0.6 },
  baldosa: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  textos: { flex: 1, minWidth: 0 },
  nombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  subtitulo: { fontSize: 15, lineHeight: 20, marginTop: 1 },
  huecoPildora: { width: 70, height: 32 },
  separador: { height: StyleSheet.hairlineWidth, marginHorizontal: 16, marginLeft: 0 },
  pie: { marginTop: 10, textAlign: "center", fontSize: 13, lineHeight: 18 },
  estado: { paddingHorizontal: 16, paddingTop: 40 },
  tituloVacio: { fontSize: 26, lineHeight: 32, fontWeight: "700", letterSpacing: -0.5 },
  textoVacio: { fontSize: 17, lineHeight: 24, fontWeight: "500", marginTop: 10, maxWidth: 340 },
  tituloError: { fontSize: 20, lineHeight: 26, fontWeight: "700" },
  espacioBoton: { marginTop: 22 },
  esqueleto: { paddingHorizontal: 16, paddingTop: 22, gap: 18 },
  filaEsqueleto: { flexDirection: "row", alignItems: "center", gap: 12 },
});
