import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Hoja } from "@/compartido/ui/Hoja";
import { usePorQue } from "../consultas/crear";
import type { EmpresaMuro, Receta } from "../modelo/tipos";

type Props = {
  empresa: EmpresaMuro | null;
  receta: Receta;
  excluida: boolean;
  alRecuperar: (ticker: string) => void;
  alCerrar: () => void;
};

/** Hoja de una empresa del muro que no entra: explica por qué y permite recuperarla si fue quitada (HOJ.muro). */
export function HojaMuroEmpresa({ empresa, receta, excluida, alRecuperar, alCerrar }: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const porQue = usePorQue();
  const [explicaciones, setExplicaciones] = useState<Record<string, string>>({});

  const claveConsulta = empresa ? `${empresa.ticker}:${JSON.stringify(receta.reglas)}:${receta.excluidas.join(",")}` : "";

  useEffect(() => {
    if (!empresa || receta.reglas.length === 0) return;
    const clave = claveConsulta;
    porQue.mutate(
      { receta, ticker: empresa.ticker },
      {
        onSuccess: (exp) => setExplicaciones((prev) => ({ ...prev, [clave]: exp })),
        onError: () => setExplicaciones((prev) => ({ ...prev, [clave]: t("app_error_generico") })),
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveConsulta]);

  const texto = !empresa
    ? null
    : receta.reglas.length === 0
      ? t("app_crear_sin_reglas_pasa")
      : (explicaciones[claveConsulta] ?? null);

  return (
    <Hoja visible={empresa !== null} titulo={empresa?.nombre ?? ""} onCerrar={alCerrar}>
      {empresa ? (
        <View style={{ gap: 14 }}>
          {texto === null ? (
            <ActivityIndicator color={color.muted} style={{ paddingVertical: 16 }} />
          ) : (
            <Text style={[styles.frase, { color: color.ink2 }]}>{texto}</Text>
          )}
          {excluida ? (
            <Boton
              pastilla
              texto={t("app_crear_recuperar")}
              onPress={() => {
                alRecuperar(empresa.ticker);
                alCerrar();
              }}
            />
          ) : null}
        </View>
      ) : null}
    </Hoja>
  );
}

const styles = StyleSheet.create({
  frase: { fontSize: 19, lineHeight: 26, fontWeight: "500" },
});
