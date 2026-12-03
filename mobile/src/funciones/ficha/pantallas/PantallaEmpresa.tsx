import { ActivityIndicator, ScrollView, StyleSheet, Text } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Cabecera } from "@/compartido/ui/Cabecera";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Vacio } from "@/compartido/ui/Vacio";
import { useEmpresa } from "../consultas/ficha";

/** Hoja de empresa (pantalla 18): las notas del día de la empresa dentro de la estrategia. */
export function PantallaEmpresa({ id, ticker }: { id: string; ticker: string }) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const empresa = useEmpresa(id, ticker);

  if (empresa.isPending) return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;
  if (empresa.isError || !empresa.data) return <Vacio titulo={t("app_ficha_no_disponible")} />;

  const e = empresa.data;
  const notas = e.notas ? Object.entries(e.notas) : [];
  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]}>
      <Cabecera titulo={e.ticker} />
      <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>
        {t("app_empresa_jornada", { jornada: e.jornada, total: e.jornada_total, dia: e.dia })}
      </Text>
      {notas.length === 0 ? (
        <Vacio titulo={t("app_empresa_sin_notas")} />
      ) : (
        <Lista>
          {notas.map(([clave, valor]) => (
            <Fila key={clave} titulo={clave} subtitulo={typeof valor === "string" || typeof valor === "number" ? String(valor) : undefined} />
          ))}
        </Lista>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ pagina: { padding: 20, gap: 16 } });
