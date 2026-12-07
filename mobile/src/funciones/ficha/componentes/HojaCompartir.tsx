import { useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Svg, { Circle, G, Line, Path, Polyline, Rect, Text as SvgText } from "react-native-svg";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useTranslations } from "use-intl";
import { Boton } from "@/compartido/ui/Boton";
import { Hoja } from "@/compartido/ui/Hoja";
import { TRAZO_ACENTO, TRAZO_TEXTO } from "@/compartido/ui/Marca";
import { Segmento } from "@/compartido/ui/Segmento";
import { useToast } from "@/compartido/toast/ProveedorToast";
import type { FichaApi } from "../modelo/tipos";
import {
  coordenadasGrafica,
  extraerDatosTarjeta,
  modosDisponibles,
  nombreArchivoTarjeta,
  recortarTexto,
  type DatosTarjeta,
  type ModoTarjeta,
  type TemaTarjeta,
} from "../modelo/tarjeta";

type Paleta = {
  fondo: string;
  borde: string | null;
  tinta: string;
  marcaAcento: string;
  periodo: string;
  estrategia: string;
  cifraPos: string;
  cifraNeg: string;
  deltaPos: string;
  deltaNeg: string;
  deltaSub: string;
  base: string;
  spLinea: string;
  miLinea: string;
  leyenda: string;
  leyendaMia: string;
  divisor: string;
  statLabel: string;
  pie: string;
  dominio: string;
};

const PALETAS: Record<TemaTarjeta, Paleta> = {
  petrol: {
    fondo: "#052522",
    borde: null,
    tinta: "#FFFFFF",
    marcaAcento: "#8FE3D6",
    periodo: "rgba(255, 255, 255, 0.56)",
    estrategia: "rgba(255, 255, 255, 0.85)",
    cifraPos: "#8FE3D6",
    cifraNeg: "#FFFFFF",
    deltaPos: "#FFFFFF",
    deltaNeg: "rgba(255, 255, 255, 0.85)",
    deltaSub: "rgba(255, 255, 255, 0.56)",
    base: "rgba(255, 255, 255, 0.14)",
    spLinea: "rgba(255, 255, 255, 0.34)",
    miLinea: "#8FE3D6",
    leyenda: "rgba(255, 255, 255, 0.62)",
    leyendaMia: "#8FE3D6",
    divisor: "rgba(255, 255, 255, 0.12)",
    statLabel: "rgba(255, 255, 255, 0.52)",
    pie: "rgba(255, 255, 255, 0.56)",
    dominio: "rgba(255, 255, 255, 0.82)",
  },
  paper: {
    fondo: "#F5F6F4",
    borde: "#DFDFDA",
    tinta: "#000000",
    marcaAcento: "#0B6E68",
    periodo: "#6E6E73",
    estrategia: "#3C3C43",
    cifraPos: "#0B6E68",
    cifraNeg: "#000000",
    deltaPos: "#0B6E68",
    deltaNeg: "#000000",
    deltaSub: "#6E6E73",
    base: "#D8D8DC",
    spLinea: "#9A9AA0",
    miLinea: "#0B6E68",
    leyenda: "#6E6E73",
    leyendaMia: "#0B6E68",
    divisor: "#DFDFDA",
    statLabel: "#6E6E73",
    pie: "#6E6E73",
    dominio: "#000000",
  },
};

const W = 380;
const PAD = 24;
const ANCHO_UTIL = W - PAD * 2;
const MARCA_ESC = 82 / 999;
const SANS = Platform.OS === "ios" ? "System" : "sans-serif";
const MONO = Platform.OS === "ios" ? "Menlo" : "monospace";

type SvgExportable = Svg & {
  toDataURL?: (cb: (base64: string) => void, options?: { width?: number; height?: number }) => void;
};

function TarjetaSvg({
  datos,
  tema,
  svgRef,
}: {
  datos: DatosTarjeta;
  tema: TemaTarjeta;
  svgRef: React.RefObject<SvgExportable | null>;
}) {
  const p = PALETAS[tema];
  const conGrafica = datos.puntos.length >= 2;
  const H = conGrafica ? 452 : 316;
  const grafY = 160;
  const grafH = 104;
  const { est, sp, yCero } = useMemo(
    () => (conGrafica ? coordenadasGrafica(datos.puntos, ANCHO_UTIL, grafH) : { est: [], sp: [], yCero: 48 }),
    [conGrafica, datos.puntos],
  );
  const puntosEst = est.map((pt) => `${(PAD + pt.x).toFixed(1)},${(grafY + pt.y).toFixed(1)}`).join(" ");
  const puntosSp = sp.map((pt) => `${(PAD + pt.x).toFixed(1)},${(grafY + pt.y).toFixed(1)}`).join(" ");
  const ultimoEst = est[est.length - 1];

  const statsY = H - 122;
  const pieY = H - 52;
  const colW = ANCHO_UTIL / 3;

  return (
    <View style={[styles.marco, { aspectRatio: W / H }]}>
      <Svg
        ref={svgRef as React.RefObject<Svg>}
        width="100%"
        height="100%"
        viewBox={`0 0 ${W} ${H}`}
        accessibilityLabel={datos.nombre}
      >
        <Rect
          x={p.borde ? 0.5 : 0}
          y={p.borde ? 0.5 : 0}
          width={p.borde ? W - 1 : W}
          height={p.borde ? H - 1 : H}
          rx={14}
          ry={14}
          fill={p.fondo}
          stroke={p.borde ?? "none"}
          strokeWidth={p.borde ? 1 : 0}
        />

        {/* Cabecera: marca Vennett + periodo */}
        <G transform={`translate(${PAD + 2 * MARCA_ESC}, ${PAD - 38 * MARCA_ESC}) scale(${MARCA_ESC})`}>
          <Path d={TRAZO_TEXTO} fill={p.tinta} />
          <Path d={TRAZO_ACENTO} fill={p.marcaAcento} />
        </G>
        <SvgText
          x={W - PAD}
          y={PAD + 13}
          fill={p.periodo}
          fontFamily={SANS}
          fontSize={12}
          fontWeight="500"
          textAnchor="end"
        >
          {recortarTexto(datos.periodo, 32)}
        </SvgText>

        {/* Estrategia + cifra protagonista + delta */}
        <SvgText
          x={PAD}
          y={84}
          fill={p.estrategia}
          fontFamily={SANS}
          fontSize={15}
          fontWeight="600"
        >
          {recortarTexto(datos.nombre, 34)}
        </SvgText>
        <SvgText
          x={PAD}
          y={130}
          fill={datos.principal >= 0 ? p.cifraPos : p.cifraNeg}
          fontFamily={SANS}
          fontSize={44}
          fontWeight="700"
          letterSpacing={-1.2}
        >
          {datos.principalTexto}
        </SvgText>

        {datos.diffTexto && datos.diffSub && (
          <>
            <SvgText
              x={W - PAD}
              y={114}
              fill={(datos.diff ?? 0) >= 0 ? p.deltaPos : p.deltaNeg}
              fontFamily={SANS}
              fontSize={16}
              fontWeight="700"
              textAnchor="end"
            >
              {datos.diffTexto}
            </SvgText>
            <SvgText
              x={W - PAD}
              y={130}
              fill={p.deltaSub}
              fontFamily={SANS}
              fontSize={12}
              fontWeight="400"
              textAnchor="end"
            >
              {datos.diffSub}
            </SvgText>
          </>
        )}

        {/* Gráfica minimalista + leyenda */}
        {conGrafica && (
          <>
            <Line
              x1={PAD}
              y1={grafY + yCero}
              x2={W - PAD}
              y2={grafY + yCero}
              stroke={p.base}
              strokeWidth={1}
              strokeDasharray="3 4"
            />
            <Polyline
              fill="none"
              stroke={p.spLinea}
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={puntosSp}
            />
            <Polyline
              fill="none"
              stroke={p.miLinea}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={puntosEst}
            />
            {ultimoEst && (
              <Circle cx={PAD + ultimoEst.x} cy={grafY + ultimoEst.y} r={3.5} fill={p.miLinea} />
            )}
            <SvgText
              x={PAD}
              y={grafY + grafH + 18}
              fill={p.leyendaMia}
              fontFamily={SANS}
              fontSize={12}
              fontWeight="600"
            >
              {`${datos.etiquetaCartera} ${datos.principalTexto}`}
            </SvgText>
            {datos.spTexto && (
              <SvgText
                x={W - PAD}
                y={grafY + grafH + 18}
                fill={p.leyenda}
                fontFamily={SANS}
                fontSize={12}
                fontWeight="400"
                textAnchor="end"
              >
                {`S&P 500 ${datos.spTexto}`}
              </SvgText>
            )}
          </>
        )}

        {/* 3 datos clave con divisor fino */}
        <Line x1={PAD} y1={statsY} x2={W - PAD} y2={statsY} stroke={p.divisor} strokeWidth={1} />
        {datos.stats.map((st, idx) => {
          const cx = PAD + idx * colW;
          return (
            <G key={`${st.etiqueta}-${idx}`}>
              <SvgText
                x={cx}
                y={statsY + 25}
                fill={p.statLabel}
                fontFamily={SANS}
                fontSize={11}
                fontWeight="400"
              >
                {recortarTexto(st.etiqueta, 17)}
              </SvgText>
              <SvgText
                x={cx}
                y={statsY + 46}
                fill={p.tinta}
                fontFamily={SANS}
                fontSize={15}
                fontWeight="600"
              >
                {recortarTexto(st.valor, 14)}
              </SvgText>
            </G>
          );
        })}

        {/* Pie: tickers + dominio */}
        <Line x1={PAD} y1={pieY} x2={W - PAD} y2={pieY} stroke={p.divisor} strokeWidth={1} />
        <SvgText
          x={PAD}
          y={pieY + 28}
          fill={p.pie}
          fontFamily={MONO}
          fontSize={11}
          fontWeight="400"
        >
          {recortarTexto(datos.tickers, 32)}
        </SvgText>
        <SvgText
          x={W - PAD}
          y={pieY + 28}
          fill={p.dominio}
          fontFamily={SANS}
          fontSize={12}
          fontWeight="600"
          textAnchor="end"
        >
          {datos.dominio}
        </SvgText>
      </Svg>
    </View>
  );
}

export function HojaCompartir({
  ficha,
  locale,
  visible,
  onCerrar,
}: {
  ficha: FichaApi;
  locale: "es" | "en";
  visible: boolean;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  const aviso = useToast();
  const svgRef = useRef<SvgExportable | null>(null);
  const modos = useMemo(() => modosDisponibles(ficha), [ficha]);

  const [tema, setTema] = useState<TemaTarjeta>("petrol");
  const [modoElegido, setModoElegido] = useState<ModoTarjeta>(modos[0] ?? "semana");
  const [exportando, setExportando] = useState(false);

  const modoActivo: ModoTarjeta = modos.includes(modoElegido) ? modoElegido : (modos[0] ?? "semana");
  const datos = useMemo(
    () => extraerDatosTarjeta(ficha, modoActivo, locale, t),
    [ficha, modoActivo, locale, t],
  );

  async function alCompartir() {
    if (!datos || exportando) return;
    const nodo = svgRef.current;
    if (!nodo || typeof nodo.toDataURL !== "function") {
      aviso.mostrar({ texto: t("ficha_compartir_error") });
      return;
    }

    setExportando(true);
    try {
      const conGrafica = datos.puntos.length >= 2;
      const H = conGrafica ? 452 : 316;
      const base64 = await new Promise<string>((resolve, reject) => {
        nodo.toDataURL?.(
          (res) => (res ? resolve(res) : reject(new Error("empty"))),
          { width: W * 2, height: H * 2 },
        );
      });

      const nombreArchivo = nombreArchivoTarjeta(ficha.nombre);
      const archivo = new File(Paths.cache, nombreArchivo);
      archivo.create({ overwrite: true, intermediates: true });
      await archivo.write(base64, { encoding: "base64" });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(archivo.uri, {
          mimeType: "image/png",
          UTI: "public.png",
          dialogTitle: `${ficha.nombre} · Vennett`,
        });
      }
    } catch {
      aviso.mostrar({ texto: t("ficha_compartir_error") });
    } finally {
      setExportando(false);
    }
  }

  return (
    <Hoja visible={visible} titulo={t("ficha_compartir_titulo")} onCerrar={onCerrar}>
      {datos && <TarjetaSvg datos={datos} tema={tema} svgRef={svgRef} />}

      <View style={styles.controles}>
        <Segmento
          compacto
          valor={tema}
          alElegir={setTema}
          opciones={[
            { valor: "petrol", texto: t("ficha_compartir_petroleo") },
            { valor: "paper", texto: t("ficha_compartir_claro") },
          ]}
        />
        {modos.length > 1 && (
          <Segmento
            compacto
            valor={modoActivo}
            alElegir={setModoElegido}
            opciones={[
              { valor: "semana", texto: t("ficha_compartir_semana") },
              { valor: "temporada", texto: t("ficha_compartir_temporada") },
            ]}
          />
        )}
      </View>

      <Boton
        texto={exportando ? t("ficha_compartir_generando") : t("ficha_compartir_enviar")}
        deshabilitado={!datos || exportando}
        onPress={alCompartir}
      />
    </Hoja>
  );
}

const styles = StyleSheet.create({
  marco: { width: "100%", maxWidth: 380, alignSelf: "center" },
  controles: { gap: 8 },
});
