import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { porcentaje, signo, claseSigno } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Cabecera } from "@/compartido/ui/Cabecera";
import { Escudo } from "@/compartido/ui/Escudo";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Pildora, type Tono } from "@/compartido/ui/Pildora";
import { Vacio } from "@/compartido/ui/Vacio";
import { useFicha } from "../consultas/ficha";

const TONO: Record<"up" | "dn" | "fl", Tono> = { up: "bien", dn: "mal", fl: "neutro" };

/** Ficha de una estrategia en lectura (pantalla 17): cartera, metodología y resultados por jornada. */
export function PantallaFicha({ id }: { id: string }) {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  const ficha = useFicha(id);

  if (ficha.isPending) return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;
  if (ficha.isError || !ficha.data) return <Vacio titulo={t("app_ficha_no_disponible")} />;

  const f = ficha.data;
  const receta = f.receta;
  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]}>
      <Cabecera titulo={f.nombre} />
      <View style={styles.cabeza}>
        <Escudo nombre={f.nombre} color1={f.escudo.color1} color2={f.escudo.color2} iniciales={f.escudo.iniciales} tamano={56} />
        <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{f.autor ?? ""}</Text>
      </View>

      <Text style={[styles.titulo, { color: color.ink }]}>{t("app_ficha_posiciones")}</Text>
      <Lista>
        {f.posiciones.map((p) => (
          <Fila
            key={p.ticker}
            titulo={p.ticker}
            subtitulo={p.entrada_dia ?? undefined}
            alPulsar={() => router.push({ pathname: "/ficha/empresa", params: { id: f.id, ticker: p.ticker } })}
            final={p.peso ? <Text style={{ color: color.ink2, fontSize: medidas.infoSize }}>{porcentaje(Number(p.peso), 1, locale)}</Text> : undefined}
          />
        ))}
      </Lista>

      <Text style={[styles.titulo, { color: color.ink }]}>{t("app_ficha_resultados")}</Text>
      {f.jornadas.length === 0 ? (
        <Vacio titulo={t("app_ficha_sin_resultados")} />
      ) : (
        <Lista>
          {f.jornadas.map((j) => {
            const rent = j.rentabilidad === null || j.rentabilidad === undefined ? null : Number(j.rentabilidad);
            const sp = j.sp500 === null || j.sp500 === undefined ? null : Number(j.sp500);
            const dif = rent !== null && sp !== null ? rent - sp : null;
            const clase = dif === null ? "fl" : claseSigno(dif);
            return (
              <Fila
                key={j.numero}
                titulo={t("app_ficha_jornada", { numero: j.numero, total: j.jornada_total })}
                subtitulo={j.puntos !== null && j.puntos !== undefined ? t("app_ficha_puntos", { puntos: j.puntos }) : undefined}
                final={
                  <View style={styles.final}>
                    <Text style={{ color: color.ink2, fontSize: medidas.infoSize }}>{rent === null ? "—" : porcentaje(rent, 1, locale)}</Text>
                    <Pildora texto={dif === null ? "—" : signo(dif, 1, locale)} tono={TONO[clase]} />
                  </View>
                }
              />
            );
          })}
        </Lista>
      )}

      {receta && (
        <>
          <Text style={[styles.titulo, { color: color.ink }]}>{t("app_ficha_empresas")}</Text>
          <Lista>
            <Fila titulo={t("app_ficha_empresas")} subtitulo={String(receta.n_empresas)} />
            <Fila titulo={t("app_ficha_reparto")} subtitulo={receta.reparto} />
            <Fila titulo={t("app_ficha_max_sector")} subtitulo={String(receta.max_por_sector)} />
          </Lista>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pagina: { padding: 20, gap: 16 },
  cabeza: { gap: 8 },
  titulo: { fontSize: 18, fontWeight: "700" },
  final: { flexDirection: "row", alignItems: "center", gap: 10 },
});
