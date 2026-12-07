import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Hoja } from "@/compartido/ui/Hoja";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { FraseMarcada } from "../componentes/FraseMarcada";
import { ListaPropuesta } from "../componentes/ListaPropuesta";
import { PasosComprobacion } from "../componentes/PasosComprobacion";
import type { PasoComprobacion } from "../modelo/propuesta";
import type { Catalogo, PropuestaNormalizada } from "../modelo/tipos";

type Props = {
  visible: boolean;
  frase: string;
  catalogo: Catalogo;
  pensando: { pasos: PasoComprobacion[]; indice: number; visibles: number } | null;
  propuesta: PropuestaNormalizada | null;
  error: string | null;
  alAlternar: (indice: number) => void;
  alSumar: () => void;
  alCerrar: () => void;
};

/** Hoja para añadir reglas con tus palabras dentro del Estudio (maqueta HOJ.palabras). */
export function HojaPalabras({
  visible,
  frase,
  catalogo,
  pensando,
  propuesta,
  error,
  alAlternar,
  alSumar,
  alCerrar,
}: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const activas = propuesta ? propuesta.items.filter((i) => i.activa) : [];

  return (
    <Hoja
      visible={visible}
      titulo={t(propuesta ? "app_crear_te_proponemos" : "app_crear_un_momento")}
      onCerrar={alCerrar}
    >
      {pensando ? (
        <View style={{ minHeight: 210 }}>
          <FraseMarcada frase={frase} />
          <PasosComprobacion pasos={pensando.pasos} indiceActivo={pensando.indice} itemsVisibles={pensando.visibles} />
        </View>
      ) : error ? (
        <View style={{ gap: 12 }}>
          <FraseMarcada frase={frase} />
          <Mensaje texto={error} />
        </View>
      ) : propuesta ? (
        <View style={{ gap: 12 }}>
          <FraseMarcada frase={frase} fragmentos={activas.map((i) => i.fragmento)} />
          {propuesta.items.length === 0 ? (
            <Text style={[styles.vacio, { color: color.ink2 }]}>{t("app_crear_sin_reglas_propuestas")}</Text>
          ) : (
            <>
              <ListaPropuesta
                items={propuesta.items}
                sinAplicar={propuesta.sinAplicar}
                catalogo={catalogo}
                alAlternar={alAlternar}
              />
              {activas.length > 0 ? (
                <Boton pastilla texto={t("app_crear_anadir_estrategia")} onPress={alSumar} />
              ) : null}
            </>
          )}
        </View>
      ) : null}
    </Hoja>
  );
}

const styles = StyleSheet.create({
  vacio: { fontSize: 17, lineHeight: 24 },
});
