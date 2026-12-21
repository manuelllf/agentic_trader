import { View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import type { ControlReorden } from "@/compartido/ui/ListaReordenada";
import { Escudo } from "@/compartido/ui/Escudo";
import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import type { Tono } from "@/compartido/ui/Pildora";
import { Sparkline } from "@/compartido/ui/Sparkline";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import {
  MODOS, puedeVerse, valorEnJornada,
  type MiembroConEstrategia, type Modo, type Panel,
} from "../modelo/ranking";
import { CabeceraRankingPrivada, FilaRankingPrivada } from "./FilaPrivada";

const TONO: Record<"up" | "dn" | "fl", Tono> = { up: "bien", dn: "mal", fl: "neutro" };
const ETIQUETA_MODO: Record<Modo, string> = {
  vs: "league_modo_vs",
  rent: "league_orden_rentabilidad",
};

type Props = {
  reorden: ControlReorden;
  filas: readonly MiembroConEstrategia[];
  nMiembros: number;
  panel: Panel;
  modoActivo: Modo;
  jornadaActiva: number | null;
  esActual: boolean;
  alCambiarModo: (m: Modo) => void;
  alAbrirOrdenar: () => void;
  alAbrirFicha: (estrategiaId: string) => void;
  alAvisarPrivada: () => void;
};

/** Clasificación de la liga (cabecera de métrica + filas con escudo, sparkline y pastilla). */
export function ListaRankingLiga({
  reorden,
  filas,
  nMiembros,
  panel,
  modoActivo,
  jornadaActiva,
  esActual,
  alCambiarModo,
  alAbrirOrdenar,
  alAbrirFicha,
  alAvisarPrivada,
}: Props) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  if (filas.length === 0) return null;

  return (
    <View style={{ marginTop: panel === "semana" ? 4 : 10 }}>
      <CabeceraRankingPrivada
        izquierda={
          panel === "semana"
            ? t("app_liga_privadas_con_resultado", { con: filas.length, total: nMiembros })
            : t("app_liga_privadas_puntos_cerradas")
        }
        derecha={t(ETIQUETA_MODO[modoActivo])}
        alPulsarDerecha={alAbrirOrdenar}
      />
      {reorden.lista(filas.map((m, indice, todas) => {
        const est = m.estrategia;
        const visible = puedeVerse(m);
        const val = valorEnJornada(m, panel, modoActivo, jornadaActiva, esActual);
        const clase = val.signoValor === null ? "fl" : claseSigno(val.signoValor);
        const tono: Tono = TONO[clase];
        const texto = modoActivo === "rent"
          ? (val.porcentaje == null ? "-" : porcentaje(Number(val.porcentaje), 1, locale))
          : (val.numero === null ? "-" : signo(val.numero, 1, locale));
        const sub = m.es_yo
          ? t("app_liga_privadas_tu")
          : visible
            ? m.alias
            : t("app_liga_privadas_alias_privada", { alias: m.alias });
        const serie = panel === "tabla" ? m.serie_temporada : esActual ? m.serie_semana : [];
        const anteriorTuya = indice > 0 ? todas[indice - 1]?.es_yo ?? false : false;
        return {
          clave: m.alias,
          nodo: (
            <FilaRankingPrivada
              sinBorde={indice === 0 || anteriorTuya}
              tuya={m.es_yo}
              posicion={indice + 1}
              escudo={<Escudo nombre={est.nombre} valor={escudoDeApi(est.escudo)} baldosa tamano={34} />}
              nombre={est.nombre}
              subtitulo={sub}
              grafica={serie.length >= 2 ? <Sparkline valores={serie} ancho={58} alto={28} tono={TONO[clase]} /> : undefined}
              pildora={{ texto, tono }}
              alPulsarPildora={() => {
                hapticaSeleccion();
                const lista = MODOS[panel];
                alCambiarModo(lista[(lista.indexOf(modoActivo) + 1) % lista.length] ?? "rent");
              }}
              alPulsar={() => {
                if (visible) alAbrirFicha(est.id);
                else alAvisarPrivada();
              }}
            />
          ),
        };
      }))}
    </View>
  );
}
