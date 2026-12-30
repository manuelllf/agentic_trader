import { Fragment, useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Animated, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { TextoEstrategia } from "@/compartido/estrategia/TextoEstrategia";
import type { ReglaDeReceta } from "@/compartido/estrategia/frase";
import { finDePlazo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { usePreviewReceta } from "@/compartido/estrategia/previewReceta";
import { useFichaMia } from "../consultas/ficha";
import { formatearDiaHora, formatearDiaMesNumero } from "../modelo/fechas";
import type { CatalogoAmpliadoMias, ElementoMias } from "../modelo/tipos";
import { CabeceraPagina } from "./CabeceraPagina";
import { useAccionesMia } from "./useAccionesMia";

type Props = {
  elemento: ElementoMias;
  cercana: boolean;
  catalogo?: CatalogoAmpliadoMias;
  proximaNumero?: number | null;
  proximaDiaInicio?: string | null;
  proximaCierre?: string | null;
  densidad: "normal" | "baja" | "muyBaja";
  alApuntarExito: (id: string) => void;
};

function nexo(ultima: string, idioma: "es" | "en"): string {
  if (idioma === "en") return " and ";
  return /^(i|hi(?!e))/i.test(ultima) ? " e " : " y ";
}

/** Página de estrategia lista para apuntar, apuntada (próxima) o borrador. */
export function PaginaTexto({
  elemento,
  cercana,
  catalogo,
  proximaNumero,
  proximaDiaInicio,
  proximaCierre,
  densidad,
  alApuntarExito,
}: Props) {
  const { color } = useTema();
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const esBorrador = elemento.estado === "borr";
  const esProx = elemento.estado === "prox";

  const ficha = useFichaMia(elemento.esNueva ? null : elemento.id, cercana && !esBorrador);
  const receta = ficha.data?.receta;
  const preview = usePreviewReceta(elemento.id, receta, cercana && !esBorrador);
  const { acciones, ejecutarApuntar, irEditar } = useAccionesMia(elemento, false, alApuntarExito);

  const nombresEmpresas = useMemo(() => {
    const mapa: Record<string, string> = { ...(receta?.nombres ?? {}) };
    for (const emp of preview.data?.elegidas ?? []) {
      mapa[emp.ticker] = emp.corto?.trim() || emp.nombre?.trim() || emp.ticker;
    }
    return mapa;
  }, [preview.data, receta?.nombres]);

  const elegidas = useMemo(
    () => (preview.data?.elegidas ?? []).map((e) => e.corto?.trim() || e.nombre?.trim() || e.ticker),
    [preview.data],
  );

  const reglasReceta = useMemo<ReglaDeReceta[]>(
    () =>
      (receta?.reglas ?? []).map((r) => ({
        clave: String(r.clave ?? ""),
        params: (r.params ?? {}) as Record<string, unknown>,
      })),
    [receta?.reglas],
  );

  const subtitulo = useMemo(() => {
    if (esBorrador) return t("mias_borrador");
    if (esProx) {
      const dia = proximaDiaInicio ? formatearDiaMesNumero(proximaDiaInicio, locale) : null;
      return dia ? t("mias_empieza_dia", { dia }) : t("mias_empieza_lunes");
    }
    return t("mias_lista_para_apuntar");
  }, [esBorrador, esProx, proximaDiaInicio, locale, t]);

  const pieTexto = useMemo(() => {
    if (esBorrador || esProx) return " ";
    if (proximaCierre) {
      const f = formatearDiaHora(finDePlazo(proximaCierre), locale);
      if (f) return t("mias_hasta_cierre", { dia: f.diaSemana, hora: f.hora });
    }
    return " ";
  }, [esBorrador, esProx, proximaCierre, locale, t]);

  const muyBajo = densidad === "muyBaja";
  const bajo = densidad === "baja";

  return (
    <View style={[styles.pagina, muyBajo && styles.paginaMuyBaja]}>
      <CabeceraPagina
        nombre={elemento.nombre}
        subtitulo={subtitulo}
        escudo={elemento.escudo}
        alPulsarTitulo={() => {
          if (esBorrador) irEditar();
          else router.push(`/ficha/${elemento.id}?desde=mias`);
        }}
        acciones={acciones}
      />

      {/* Cabe entero casi siempre; una receta muy larga se desplaza aquí en vez de cortarse. */}
      <ScrollView
        alwaysBounceVertical={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        style={styles.tx}
        contentContainerStyle={[styles.txDentro, bajo && styles.txBaja, muyBajo && styles.txMuyBaja]}
      >
        {esBorrador ? (
          <View style={styles.borradorLinea}>
            <Text style={[styles.idea, bajo && styles.ideaBaja, { color: color.ink2 }]}>
              {elemento.idea?.trim() || t("mias_idea_vacia")}
              {" "}
              <CursorParpadeante color={color.accent} />
            </Text>
          </View>
        ) : (
          <>
            {receta && (
              <TextoEstrategia
                reglas={reglasReceta}
                catalogo={catalogo?.reglas ?? []}
                sectores={catalogo?.sectores ?? {}}
                nombres={nombresEmpresas}
                pesos={receta.pesos ?? {}}
                nEmpresas={receta.n_empresas}
                reparto={receta.reparto}
                maxPorSector={receta.max_por_sector}
                cadaDia1={elemento.cadaDia1}
                tamano="grande"
                densidad={densidad}
              />
            )}

            {elegidas.length > 0 && (
              <Text
                style={[
                  styles.frase,
                  bajo && styles.fraseBaja,
                  muyBajo && styles.fraseMuyBaja,
                  { color: color.ink2 },
                ]}
              >
                {t("mias_hoy_entrarian")}
                {elegidas.map((nom, i) => {
                  const sep = i === 0 ? "" : i === elegidas.length - 1 ? nexo(nom, locale) : ", ";
                  return (
                    <Fragment key={`${i}-${nom}`}>
                      {sep}
                      <Text style={{ color: color.ink, fontWeight: "600" }}>{nom}</Text>
                    </Fragment>
                  );
                })}
                .
              </Text>
            )}
          </>
        )}
      </ScrollView>

      {esBorrador ? (
        <Boton texto={t("mias_seguir_escribiendo")} onPress={irEditar} />
      ) : esProx ? (
        <Boton
          texto={t("mias_ver_cartera")}
          neutro
          onPress={() => router.push(`/ficha/${elemento.id}?desde=mias`)}
        />
      ) : (
        <Boton
          texto={
            proximaNumero != null
              ? t("mias_apuntar_jornada", { n: proximaNumero })
              : t("mias_apuntar_proxima")
          }
          onPress={ejecutarApuntar}
        />
      )}

      {!muyBajo && (
        <Text numberOfLines={1} style={[styles.pie, { color: color.muted }]}>
          {pieTexto}
        </Text>
      )}

    </View>
  );
}

function CursorParpadeante({ color }: { color: string }) {
  const [opacidad] = useState(() => new Animated.Value(1));

  useEffect(() => {
    let activo = true;
    let anim: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled().then((reducir) => {
      if (!activo || reducir) return;
      anim = Animated.loop(
        Animated.sequence([
          Animated.delay(550),
          Animated.timing(opacidad, { toValue: 0, duration: 1, useNativeDriver: true }),
          Animated.delay(550),
          Animated.timing(opacidad, { toValue: 1, duration: 1, useNativeDriver: true }),
        ]),
      );
      anim.start();
    });
    return () => {
      activo = false;
      anim?.stop();
    };
  }, [opacidad]);

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.cursor, { backgroundColor: color, opacity: opacidad }]}
    />
  );
}

const styles = StyleSheet.create({
  pagina: { flex: 1, paddingHorizontal: 16, paddingTop: 18 },
  paginaMuyBaja: { paddingTop: 12 },
  tx: { flex: 1 },
  txDentro: { paddingTop: 26, paddingBottom: 12 },
  txBaja: { paddingTop: 16 },
  txMuyBaja: { paddingTop: 14 },
  borradorLinea: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  idea: { fontSize: 31, lineHeight: 40, fontWeight: "600", letterSpacing: -0.45 },
  ideaBaja: { fontSize: 25, lineHeight: 33 },
  cursor: { width: 3, height: 26, borderRadius: 1.5, transform: [{ translateY: 3 }] },
  frase: { fontSize: 17, lineHeight: 25, fontWeight: "500", marginTop: 14 },
  fraseBaja: { fontSize: 16, lineHeight: 23 },
  fraseMuyBaja: { fontSize: 15, lineHeight: 21 },
  pie: { textAlign: "center", marginTop: 8, fontSize: 13, lineHeight: 18 },
});
