import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import Svg, { Circle, Path } from "react-native-svg";
import { porcentaje, signo, claseSigno } from "@vennett/liga-dominio";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Escudo } from "@/compartido/ui/Escudo";
import { CASA } from "@/compartido/ui/casas";
import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { HojaAcciones, type AccionHoja } from "@/compartido/ui/HojaAcciones";
import { BotonCabecera, colorIconoCabecera } from "@/compartido/ui/BotonCabecera";
import { MenuFlotante } from "@/compartido/ui/MenuFlotante";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Segmento } from "@/compartido/ui/Segmento";
import { Vacio } from "@/compartido/ui/Vacio";
import { useCopiarEstrategia, useReportarEstrategia } from "../consultas/acciones";
import { useCatalogoFicha, useFicha } from "../consultas/ficha";
import { CarteraFicha } from "../componentes/CarteraFicha";
import { HojaCompartir } from "../componentes/HojaCompartir";
import { MetodologiaFicha } from "../componentes/MetodologiaFicha";
import { ResultadosFicha } from "../componentes/ResultadosFicha";
import { puedeCompartirFicha } from "../modelo/tarjeta";
import type { MercadoFicha } from "../modelo/tipos";

type Seccion = "cartera" | "metodologia" | "resultados";

/** Ficha de una estrategia en lectura (pantalla 17): cartera, metodología y resultados con gráfica y métricas. */
export function PantallaFicha({ id }: { id: string; desde?: "liga" | "mias" | "privadas" }) {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const ficha = useFicha(id);
  const catalogo = useCatalogoFicha(Boolean(ficha.data?.receta));
  const [seccion, setSeccion] = useState<Seccion>("cartera");
  const sesion = useSesion();
  const aviso = useToast();
  const copiar = useCopiarEstrategia();
  const reportar = useReportarEstrategia();
  const [menu, setMenu] = useState(false);
  const [motivos, setMotivos] = useState(false);
  const [compartir, setCompartir] = useState(false);
  const fallo = () => aviso.mostrar({ texto: t("system_operation_failed") });
  const dentro = sesion.estado === "dentro";

  // Mantiene PaginaDetalle montada durante la carga para no alternar headerShown tras el push.
  if (ficha.isPending) {
    return (
      <PaginaDetalle titulo="">
        <View style={styles.cabeza}>
          <Esqueleto alto={56} ancho={56} />
          <View style={{ flex: 1, gap: 8 }}>
            <Esqueleto alto={24} ancho="65%" />
            <Esqueleto alto={16} ancho="40%" />
          </View>
        </View>
        <Esqueleto alto={40} ancho="45%" />
        <Esqueleto alto={36} ancho="100%" />
        <Esqueleto alto={160} ancho="100%" />
      </PaginaDetalle>
    );
  }

  if (ficha.isError || !ficha.data) {
    return (
      <PaginaDetalle titulo={t("app_ficha_no_disponible")}>
        <Vacio titulo={t("app_ficha_no_disponible")} />
      </PaginaDetalle>
    );
  }

  const f = ficha.data;
  const puedeCopiar = dentro && !f.es_dueno && !f.casa && f.visibilidad === "publicada" && Boolean(f.receta);
  const lanzarCopia = () => {
    copiar.mutate(id, {
      onSuccess: (nuevaId) => {
        aviso.mostrar({ texto: t("app_ficha_copiada_ok") });
        if (nuevaId) router.push(`/editar/${nuevaId}`);
      },
      onError: fallo,
    });
  };

  const acciones: AccionHoja[] = [
    ...(puedeCopiar ? [{ texto: t("app_ficha_copiar"), onPress: lanzarCopia }] : []),
    ...(dentro && !f.es_dueno ? [{ texto: t("app_ficha_reportar"), onPress: () => setMotivos(true) }] : []),
  ];
  const motivosReporte = ["app_ficha_motivo_ofensivo", "app_ficha_motivo_suplantacion", "app_ficha_motivo_spam", "app_ficha_motivo_otro"]
    .map((clave) => ({
      texto: t(clave),
      onPress: () =>
        reportar.mutate(
          { id, motivo: t(clave) },
          {
            onSuccess: () => aviso.mostrar({ texto: t("app_ficha_reportada_ok") }),
            onError: fallo,
          },
        ),
    }));

  const jornadas = f.jornadas ?? [];
  const ultima = jornadas.length > 0 ? jornadas[jornadas.length - 1] : undefined;
  const rentUltima = ultima && ultima.rentabilidad != null ? Number(ultima.rentabilidad) : null;
  const spUltima = ultima && ultima.sp500 != null ? Number(ultima.sp500) : null;
  const mercado = (f.mercado ?? null) as MercadoFicha | null;
  const rentSemana = mercado?.rentabilidad != null ? Number(mercado.rentabilidad) : null;
  const cifra =
    rentSemana !== null && mercado?.sp500 != null
      ? {
          etiqueta: t("app_ficha_semana", { numero: ultima?.numero ?? 0, total: ultima?.jornada_total ?? 0 }),
          valor: rentSemana,
          sp: Number(mercado.sp500),
          dif: mercado.diferencia != null ? Number(mercado.diferencia) : rentSemana - Number(mercado.sp500),
        }
      : rentUltima !== null
        ? {
            etiqueta: t("app_ficha_ultima", { numero: ultima?.numero ?? 0, total: ultima?.jornada_total ?? 0 }),
            valor: rentUltima,
            sp: spUltima,
            dif: spUltima !== null ? rentUltima - spUltima : null,
          }
        : null;

  const subtitulo = f.casa
    ? t("app_ficha_sub_casa")
    : f.es_dueno
      ? t("app_ficha_tuya")
      : f.autor
        ? t("app_ficha_sub_autor", { autor: f.autor })
        : t("app_ficha_sub_retirada");

  const tabs: { clave: Seccion; texto: string }[] = [
    { clave: "cartera", texto: t("app_ficha_cartera") },
    { clave: "metodologia", texto: t("app_ficha_metodologia") },
    { clave: "resultados", texto: t("app_ficha_resultados") },
  ];

  const puedeCompartir = puedeCompartirFicha(f);
  const botonCompartir = puedeCompartir ? (
    <BotonCabecera etiqueta={t("ficha_compartir_aria", { name: f.nombre })} alPulsar={() => setCompartir(true)}>
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={colorIconoCabecera(color)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M12 3v12" />
        <Path d="M7.5 7.5 12 3l4.5 4.5" />
        <Path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
      </Svg>
    </BotonCabecera>
  ) : null;

  const botonDerecha = f.es_dueno ? (
    <BotonCabecera etiqueta={t("app_ficha_editar")} alPulsar={() => router.push(`/editar/${f.id}`)}>
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={colorIconoCabecera(color)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M4 20h4L19 9l-4-4L4 16v4Z" />
        <Path d="m13.5 6.5 4 4" />
      </Svg>
    </BotonCabecera>
  ) : acciones.length > 0 ? (
    <BotonCabecera etiqueta={t("app_ficha_menu")} alPulsar={() => setMenu(true)}>
      <Svg width={22} height={22} viewBox="0 0 24 24" fill={colorIconoCabecera(color)}>
        <Circle cx={5} cy={12} r={1.9} />
        <Circle cx={12} cy={12} r={1.9} />
        <Circle cx={19} cy={12} r={1.9} />
      </Svg>
    </BotonCabecera>
  ) : null;

  const derecha = botonCompartir && botonDerecha ? (
    <View style={styles.accionesCab}>
      {botonCompartir}
      {botonDerecha}
    </View>
  ) : (botonCompartir ?? botonDerecha ?? undefined);

  const colorHalo = f.casa ? CASA[f.casa].color : escudoDeApi(f.escudo).color1;

  return (
    <PaginaDetalle titulo={f.nombre} tituloAlBajar haloColor={colorHalo} derecha={derecha}>
      <MenuFlotante visible={menu} acciones={acciones} onCerrar={() => setMenu(false)} />
      <HojaAcciones visible={motivos} titulo={t("app_ficha_reportar_titulo")} acciones={motivosReporte} onCerrar={() => setMotivos(false)} />
      {puedeCompartir && <HojaCompartir ficha={f} locale={locale} visible={compartir} onCerrar={() => setCompartir(false)} />}

      <View style={styles.cabeza}>
        <Escudo nombre={t("app_ficha_escudo", { nombre: f.nombre })} valor={escudoDeApi(f.escudo)} tamano={56} baldosa casa={f.casa ?? null} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" style={styles.nombre(color.ink)}>{f.nombre}</Text>
          <Text style={{ color: color.muted, fontSize: 15, lineHeight: 20 }}>{subtitulo}</Text>
        </View>
      </View>

      {cifra && (
        <View style={{ gap: 2 }}>
          <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18 }}>{cifra.etiqueta}</Text>
          <Text style={styles.cifra(color.ink)}>{porcentaje(cifra.valor, 1, locale)}</Text>
          {cifra.dif !== null && cifra.sp !== null && (
            <Text style={{ color: claseSigno(cifra.dif) === "up" ? color.good : claseSigno(cifra.dif) === "dn" ? color.bad : color.muted, fontSize: 15, lineHeight: 20, fontWeight: "600" }}>
              {t("app_ficha_frente_sp", { dif: signo(cifra.dif, 1, locale), sp: porcentaje(cifra.sp, 1, locale) })}
            </Text>
          )}
        </View>
      )}

      <Segmento opciones={tabs.map((s) => ({ valor: s.clave, texto: s.texto }))} valor={seccion} alElegir={(v: Seccion) => setSeccion(v)} />

      {seccion === "cartera" && <CarteraFicha ficha={f} locale={locale} />}
      {seccion === "metodologia" && (
        <MetodologiaFicha
          ficha={f}
          catalogo={catalogo.data ?? null}
          locale={locale}
          puedeCopiar={puedeCopiar}
          ocupado={copiar.isPending}
          onCopiar={lanzarCopia}
        />
      )}
      {seccion === "resultados" && <ResultadosFicha ficha={f} locale={locale} />}
    </PaginaDetalle>
  );
}

const styles = {
  ...StyleSheet.create({
    cabeza: { flexDirection: "row", alignItems: "center", gap: 14 },
    accionesCab: { flexDirection: "row", alignItems: "center", gap: 8 },
  }),
  // Maqueta de la ficha: nombre 28/700 y la cifra de la semana 34/700.
  nombre: (tinta: string) => ({ color: tinta, fontSize: 28, lineHeight: 34, fontWeight: "700" as const, letterSpacing: -0.4 }),
  cifra: (tinta: string) => ({ color: tinta, fontSize: 34, lineHeight: 41, fontWeight: "700" as const, letterSpacing: -0.6, fontVariant: ["tabular-nums" as const] }),
};
