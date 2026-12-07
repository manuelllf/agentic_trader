import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { porcentaje } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { BaldosaTicker, TituloPagina } from "@/compartido/ui/TituloPagina";
import { Vacio } from "@/compartido/ui/Vacio";
import { useExcluirEmpresa, useRecuperarEmpresa, useVolverFormacion } from "@/compartido/liga/estrategias";
import { useMisEstrategias } from "../consultas/estrategias";
import { useVentanas } from "../consultas/ventana";

/** Ventana de cambios (pantalla 21): quitar y recuperar empresas hasta el cierre de la semana. */
export function PantallaVentana({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const aviso = useToast();
  const { color } = useTema();
  const ventanas = useVentanas(true);
  const mias = useMisEstrategias(true);
  const excluir = useExcluirEmpresa();
  const recuperar = useRecuperarEmpresa();
  const volver = useVolverFormacion();

  const nombre = mias.data?.find((e) => e.id === id)?.nombre ?? "";
  const v = ventanas.data?.find((x) => x.estrategia_id === id);
  const fallo = () => aviso.mostrar({ texto: t("system_operation_failed") });
  const cierra = v ? new Date(v.cierra).toLocaleString(locale, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "";
  const titulo = t("app_ventana_titulo", { nombre });

  if (ventanas.isPending || mias.isPending) return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;
  if (!v) {
    return (
      <PaginaDetalle titulo={titulo}>
        <Vacio titulo={t("app_ventana_sin_t")} texto={t("app_ventana_sin_d")} />
        <Boton secundario texto={t("app_volver")} onPress={() => router.back()} />
      </PaginaDetalle>
    );
  }

  const formando = v.fase === "formando";
  const cambiable = v.fase === "cambios";
  const quitadas = v.quitadas ?? [];
  const cartera = v.cartera ?? [];
  const deshacible = quitadas.length > 0;
  const accion = (texto: string, alPulsar: () => void) => (
    <Text accessibilityRole="button" onPress={alPulsar} style={[styles.accion, { color: color.accent }]}>{texto}</Text>
  );

  return (
    // Maqueta: el título va grande en la página y la barra solo lo muestra al bajar.
    <PaginaDetalle titulo={titulo} tituloAlBajar>
      <TituloPagina
        titulo={formando ? t("app_ventana_formando_t") : titulo}
        descripcion={formando ? t("app_ventana_formando_d") : cambiable ? t("app_ventana_cambios_d", { cierra }) : t("app_ventana_siguiente_d")}
      />

      {formando && (
        <View style={{ gap: 10 }}>
          <Esqueleto alto={56} ancho="100%" />
          <Esqueleto alto={56} ancho="100%" />
          <Esqueleto alto={56} ancho="100%" />
        </View>
      )}

      {!formando && cartera.length > 0 && (
        <Lista sangria={68}>
          {cartera.map((f) => {
            const peso = (f as { peso?: number | string | null }).peso;
            const pesoTxt = peso != null ? porcentaje(Number(peso), 1, locale).replace(/^\+/, "") : null;
            return (
              <Fila
                key={f.ticker}
                inicio={<BaldosaTicker ticker={f.ticker} />}
                titulo={f.nombre ?? f.ticker}
                subtitulo={f.sector ?? f.ticker}
                final={
                  <View style={styles.final}>
                    {pesoTxt ? <Text style={[styles.peso, { color: color.muted }]}>{pesoTxt}</Text> : null}
                    {cambiable ? accion(t("app_ventana_quitar"), () => excluir.mutate({ id, ticker: f.ticker }, { onError: fallo })) : null}
                  </View>
                }
              />
            );
          })}
        </Lista>
      )}

      {quitadas.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text style={[styles.seccion, { color: color.muted }]}>{t("app_ventana_quitadas", { n: quitadas.length })}</Text>
          <Lista sangria={68}>
            {quitadas.map((q) => (
              <Fila
                key={q.ticker}
                inicio={<BaldosaTicker ticker={q.ticker} />}
                titulo={q.nombre ?? q.ticker}
                subtitulo={q.ticker}
                final={cambiable ? accion(t("app_ventana_recuperar"), () => recuperar.mutate({ id, ticker: q.ticker }, { onError: fallo })) : undefined}
              />
            ))}
          </Lista>
        </View>
      )}

      {cambiable && deshacible && (
        <Boton secundario texto={t("app_ventana_volver")} onPress={() => volver.mutate(id, { onError: fallo })} />
      )}
      {!formando && !cambiable && (
        <Boton secundario texto={t("app_mias_menu_editar")} onPress={() => router.push(`/editar/${id}`)} />
      )}
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  final: { flexDirection: "row", alignItems: "center", gap: 8 },
  peso: { fontSize: 15, fontVariant: ["tabular-nums"] },
  accion: { fontSize: 15, paddingVertical: 10, paddingLeft: 6 },
  seccion: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16 },
});
