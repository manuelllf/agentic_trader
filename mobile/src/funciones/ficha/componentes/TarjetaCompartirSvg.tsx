import { useId, useMemo } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Path, Polyline, Rect, Stop, Text as SvgText } from "react-native-svg";
import { CASA } from "@/compartido/ui/casas";
import { AJUSTE_GLIFO, BALDOSA, escudoDeApi, luminancia } from "@/compartido/ui/escudoDatos";
import { TRAZO_ACENTO, TRAZO_TEXTO } from "@/compartido/ui/Marca";
import { coordenadasGrafica, recortarTexto, type DatosTarjeta, type TemaTarjeta } from "../modelo/tarjeta";

type Paleta = {
  fondo: string;
  borde: string | null;
  tinta: string;
  acento: string;
  mut: string;
  spLinea: string;
  anillo: string;
};

const PALETAS: Record<TemaTarjeta, Paleta> = {
  petrol: {
    fondo: "#0B3F3C",
    borde: null,
    tinta: "#F3F8F7",
    acento: "#7FD0C9",
    mut: "#A9C9C6",
    spLinea: "#6A9A96",
    anillo: "rgba(255,255,255,0.22)",
  },
  paper: {
    fondo: "#F5F6F4",
    borde: "#DFDFDA",
    tinta: "#111315",
    acento: "#0B6E68",
    mut: "#606A72",
    spLinea: "#AEB8B7",
    anillo: "rgba(0,0,0,0.14)",
  },
};

export const TARJETA_W = 268;
export const TARJETA_H = 330;
const PAD = 22;
const MARCA_ESC = 72 / 999;
const SANS = Platform.OS === "ios" ? "System" : "sans-serif";

export type SvgExportable = Svg & {
  toDataURL?: (cb: (base64: string) => void, options?: { width?: number; height?: number }) => void;
};

function EscudoEnSvg({ datos, anillo }: { datos: DatosTarjeta; anillo: string }) {
  const clipId = `te-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const valor = escudoDeApi(datos.escudo);
  const casa = datos.casa ?? null;
  const c1 = casa ? CASA[casa].color : valor.color1 || "#0B6E68";
  const c2 = casa ? c1 : valor.color2 || c1;
  const claro = luminancia(c1) > 0.4;
  const tinta = casa ? CASA[casa].tinta : claro ? "#111315" : "#FFFFFF";
  const ini = (casa ? CASA[casa].glifo : valor.iniciales || "").slice(0, 2);
  const ajuste = AJUSTE_GLIFO[ini];
  const tam = (ini.length > 1 ? 14 : casa ? 21 : 19) * (ajuste?.escala ?? 1);
  const liso = valor.dibujo === "liso";

  return (
    <G transform={`translate(${PAD}, ${PAD}) scale(${36 / 40})`}>
      {casa ? (
        <>
          <Rect x={1.5} y={1.5} width={37} height={37} rx={9} fill={c1} />
          <Rect x={4} y={4} width={32} height={32} rx={6.5} fill="none" stroke="#FFFFFF" strokeOpacity={0.24} strokeWidth={0.8} />
        </>
      ) : (
        <>
          <Defs>
            <ClipPath id={clipId}>
              <Path d={BALDOSA} />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${clipId})`}>
            {valor.dibujo === "mitades" && (
              <>
                <Rect width={40} height={40} fill={c1} />
                <Rect x={20} width={20} height={40} fill={c2} />
              </>
            )}
            {valor.dibujo === "diagonal" && (
              <>
                <Rect width={40} height={40} fill={c1} />
                <Path d="M40 0V40H0Z" fill={c2} />
              </>
            )}
            {valor.dibujo === "franja" && (
              <>
                <Rect width={40} height={40} fill={c1} />
                <Rect x={14} width={12} height={40} fill={c2} />
              </>
            )}
            {liso && <Rect width={40} height={40} fill={c1} />}
          </G>
          <Path d={BALDOSA} fill="none" stroke={anillo} strokeWidth={1.5} />
        </>
      )}
      {ini ? (
        <SvgText
          x={20}
          y={21.5 + (ajuste?.dy ?? 0)}
          textAnchor="middle"
          alignmentBaseline="middle"
          fontWeight="800"
          fontSize={tam}
          fill={tinta}
        >
          {ini}
        </SvgText>
      ) : null}
    </G>
  );
}

/** Tarjeta SVG exportable a PNG (maqueta R25). */
export function TarjetaCompartirSvg({
  datos,
  tema,
  svgRef,
}: {
  datos: DatosTarjeta;
  tema: TemaTarjeta;
  svgRef: React.RefObject<SvgExportable | null>;
}) {
  const gradId = `tg-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const p = PALETAS[tema];
  const conGrafica = datos.puntos.length >= 2;
  const grafX = 0;
  const grafY = 76;
  const grafW = TARJETA_W - 76;
  const grafH = 114;

  const { est, sp } = useMemo(
    () => (conGrafica ? coordenadasGrafica(datos.puntos, grafW, grafH) : { est: [], sp: [] }),
    [conGrafica, datos.puntos, grafW],
  );
  const puntosEst = est.map((pt) => `${(grafX + pt.x).toFixed(1)},${(grafY + pt.y).toFixed(1)}`).join(" ");
  const puntosSp = sp.map((pt) => `${(grafX + pt.x).toFixed(1)},${(grafY + pt.y).toFixed(1)}`).join(" ");
  const ultimoEst = est[est.length - 1];
  const ultimoSp = sp[sp.length - 1];
  const areaEst =
    conGrafica && est.length >= 2
      ? `M${(grafX + est[0]!.x).toFixed(1)},${grafY + grafH} L${puntosEst.replace(/ /g, " L")} L${(grafX + ultimoEst!.x).toFixed(1)},${grafY + grafH} Z`
      : "";

  return (
    <View style={styles.marco}>
      <Svg
        ref={svgRef as React.RefObject<Svg>}
        width="100%"
        height="100%"
        viewBox={`0 0 ${TARJETA_W} ${TARJETA_H}`}
        accessibilityLabel={datos.nombre}
      >
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={p.acento} stopOpacity={0.22} />
            <Stop offset="1" stopColor={p.acento} stopOpacity={0} />
          </LinearGradient>
        </Defs>

        <Rect
          x={p.borde ? 0.5 : 0}
          y={p.borde ? 0.5 : 0}
          width={p.borde ? TARJETA_W - 1 : TARJETA_W}
          height={p.borde ? TARJETA_H - 1 : TARJETA_H}
          rx={26}
          ry={26}
          fill={p.fondo}
          stroke={p.borde ?? "none"}
          strokeWidth={p.borde ? 1 : 0}
        />

        <EscudoEnSvg datos={datos} anillo={p.anillo} />
        <SvgText x={PAD + 46} y={PAD + 24} fill={p.tinta} fontFamily={SANS} fontSize={18} fontWeight="700">
          {recortarTexto(datos.nombre, 20)}
        </SvgText>

        {conGrafica && (
          <>
            {areaEst ? <Path d={areaEst} fill={`url(#${gradId})`} /> : null}
            <Polyline fill="none" stroke={p.spLinea} strokeWidth={1.6} strokeDasharray="3 4" strokeLinecap="round" strokeLinejoin="round" points={puntosSp} />
            <Polyline fill="none" stroke={p.tinta} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" points={puntosEst} />
            {ultimoEst && (
              <>
                <Circle cx={grafX + ultimoEst.x} cy={grafY + ultimoEst.y} r={4.5} fill={p.tinta} />
                <SvgText x={grafX + ultimoEst.x + 10} y={grafY + ultimoEst.y + 4} fill={p.tinta} fontFamily={SANS} fontSize={13} fontWeight="700">
                  {datos.principalTexto}
                </SvgText>
              </>
            )}
            {ultimoSp && datos.spTexto && (
              <SvgText x={grafX + ultimoSp.x + 10} y={grafY + ultimoSp.y + 4} fill={p.mut} fontFamily={SANS} fontSize={12} fontWeight="500">
                {datos.spTexto}
              </SvgText>
            )}
          </>
        )}

        <SvgText x={PAD} y={254} fill={p.tinta} fontFamily={SANS} fontSize={46} fontWeight="700" letterSpacing={-1.4}>
          {datos.cifraGrande}
        </SvgText>
        <SvgText x={PAD} y={276} fill={p.mut} fontFamily={SANS} fontSize={13.5} fontWeight="400">
          {recortarTexto(datos.subtitulo, 34)}
        </SvgText>

        <G transform={`translate(${PAD}, 293) scale(${MARCA_ESC})`}>
          <Path d={TRAZO_TEXTO} fill={p.tinta} />
          <Path d={TRAZO_ACENTO} fill={p.acento} />
        </G>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  marco: { width: TARJETA_W, height: TARJETA_H, alignSelf: "center", marginVertical: 4 },
});
