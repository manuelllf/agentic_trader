import { Fragment } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocale } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import {
  fraseRegla,
  prioridadDe,
  type IdiomaFrase,
  type ReglaConFrase,
  type ReglaDeReceta,
} from "./frase";

export type PropsTextoEstrategia = {
  reglas: readonly ReglaDeReceta[];
  catalogo: readonly ReglaConFrase[];
  sectores: Record<string, string>;
  nombres: Record<string, string>;
  pesos: Record<string, number>;
  nEmpresas: number;
  reparto: string;
  maxPorSector: number;
  cadaDia1?: string | null;
  tamano: "grande" | "normal";
  /** Compresión vertical en pantallas bajas (@container 780 / 690). */
  densidad?: "normal" | "baja" | "muyBaja";
};

function nexoLista(ultima: string, idioma: IdiomaFrase): string {
  if (idioma === "en") return " and ";
  return /^(i|hi(?!e))/i.test(ultima) ? " e " : " y ";
}

function etiquetaPrioridad(
  prio: ReturnType<typeof prioridadDe>,
  idioma: IdiomaFrase,
): string | null {
  if (prio === "equilibrado") return null;
  if (idioma === "en") {
    if (prio === "negocio") return "business";
    if (prio === "precio") return "price";
    if (prio === "solidez") return "strength";
    return "custom";
  }
  if (prio === "negocio") return "negocio";
  if (prio === "precio") return "precio";
  if (prio === "solidez") return "solidez";
  return "a medida";
}

/**
 * Manifiesto de solo lectura de una estrategia (maqueta `manif(E)` y `manif(E, 0, 1)`).
 * Compartido entre Mías (tamaño grande) y el resumen final de Crear (tamaño normal).
 */
export function TextoEstrategia({
  reglas,
  catalogo,
  sectores,
  nombres,
  pesos,
  nEmpresas,
  reparto,
  maxPorSector,
  cadaDia1,
  tamano,
  densidad = "normal",
}: PropsTextoEstrategia) {
  const { color } = useTema();
  const idioma: IdiomaFrase = useLocale() === "en" ? "en" : "es";
  const grande = tamano === "grande";

  const frases = reglas
    .map((r) => {
      const def = catalogo.find((c) => c.clave === r.clave);
      if (!def) return null;
      return fraseRegla(def, r, sectores, nombres, idioma);
    })
    .filter((f): f is string => Boolean(f));

  const estiloMani = grande
    ? densidad === "muyBaja"
      ? styles.maniMuyBaja
      : densidad === "baja"
        ? styles.maniBaja
        : styles.maniGrande
    : styles.maniNormal;

  const estiloCar = grande
    ? densidad === "baja"
      ? styles.carBaja
      : styles.carGrande
    : styles.maniNormal;

  const negritaMani = { color: color.ink, fontWeight: "700" as const };
  const negritaCar = { color: color.ink, fontWeight: grande ? ("600" as const) : ("700" as const) };

  const prio = etiquetaPrioridad(prioridadDe(pesos), idioma);
  const igual = reparto === "igual";
  const revisar = cadaDia1 !== "mantener";
  const ocultarCartera = grande && densidad === "muyBaja";

  return (
    <View>
      <Text style={[estiloMani, { color: color.ink2 }]}>
        {idioma === "en" ? "Looking for companies " : "Busco empresas "}
        {frases.length === 0 ? (
          <Text style={negritaMani}>
            {idioma === "en" ? "of all kinds" : "de todo tipo"}
          </Text>
        ) : (
          frases.map((f, i) => {
            const sep =
              i === 0
                ? ""
                : i === frases.length - 1
                  ? nexoLista(f, idioma)
                  : ", ";
            return (
              <Fragment key={`${i}-${f}`}>
                {sep}
                <Text style={negritaMani}>{f}</Text>
              </Fragment>
            );
          })
        )}
        .
      </Text>

      {!ocultarCartera && (
        <Text style={[estiloCar, styles.segundo, { color: color.ink2 }]}>
          {idioma === "en" ? "Portfolio of " : "Cartera de "}
          <Text style={negritaCar}>
            {idioma === "en"
              ? nEmpresas === 1
                ? "1 company"
                : `${nEmpresas} companies`
              : nEmpresas === 1
                ? "1 empresa"
                : `${nEmpresas} empresas`}
          </Text>
          {nEmpresas !== 1 && (
            <>
              {idioma === "en" ? " with " : " con "}
              <Text style={negritaCar}>
                {idioma === "en"
                  ? igual
                    ? "equal weight"
                    : "more weight for higher-rated ones"
                  : igual
                    ? "el mismo peso"
                    : "más peso para las de mejor nota"}
              </Text>
            </>
          )}
          {maxPorSector > 0 && (
            <>
              {", "}
              <Text style={negritaCar}>
                {idioma === "en"
                  ? `at most ${maxPorSector} per sector`
                  : `${maxPorSector} por sector como máximo`}
              </Text>
            </>
          )}
          .
          {prio && (
            <>
              {idioma === "en" ? " Priority: " : " Prioridad: "}
              <Text style={negritaCar}>{prio}</Text>.
            </>
          )}
          {" "}
          <Text style={negritaCar}>
            {idioma === "en"
              ? revisar
                ? "Monthly review"
                : "No monthly review"
              : revisar
                ? "Revisión mensual"
                : "Sin revisión mensual"}
          </Text>
          .
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  maniGrande: { fontSize: 24, lineHeight: 33, fontWeight: "600", letterSpacing: -0.36 },
  maniBaja: { fontSize: 20, lineHeight: 28, fontWeight: "600", letterSpacing: -0.3 },
  maniMuyBaja: { fontSize: 20, lineHeight: 27, fontWeight: "600", letterSpacing: -0.3 },
  maniNormal: { fontSize: 20, lineHeight: 29, fontWeight: "600", letterSpacing: -0.3 },
  carGrande: { fontSize: 17, lineHeight: 25, fontWeight: "500" },
  carBaja: { fontSize: 16, lineHeight: 23, fontWeight: "500" },
  segundo: { marginTop: 14 },
});
