import { useState } from "react";
import { Alert, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { ErrorApi } from "@/compartido/api/Api";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { MenuPuntos } from "@/compartido/ui/MenuPuntos";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Pildora } from "@/compartido/ui/Pildora";
import { Vacio } from "@/compartido/ui/Vacio";
import {
  HojaAddPosicionSeguimiento,
  HojaAnadirEmpresaSeguimiento,
  HojaListaSeguimiento,
} from "../componentes/HojasSeguimiento";
import { useBorradoConDeshacer } from "../componentes/useBorradoConDeshacer";
import { Baldosa } from "../componentes/ListaSeguimiento";
import {
  useBorrarLista,
  useQuitarItemLista,
  useResumenSeguimiento,
} from "../consultas/seguimiento";
import {
  dolares,
  nombresDePrecios,
  porcentajeSeguimiento,
  preciosDeLista,
  tonoPct,
} from "../modelo/seguimiento";

function IconoPasar() {
  const { color } = useTema();
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path d="M12 5v14M5 12h14" fill="none" stroke={color.accent} strokeWidth={2.2} strokeLinecap="round" />
    </Svg>
  );
}

function IconoQuitar() {
  const { color } = useTema();
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke={color.bad} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Detalle de lista de seguimiento: empresas vigiladas con precio y variación de hoy si se conocen. */
export function PantallaListaSeguimiento({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const { color } = useTema();
  const aviso = useToast();
  const borrarLista = useBorrarLista();
  const quitarItem = useQuitarItemLista();
  const [refrescando, setRefrescando] = useState(false);
  const [hojaEditar, setHojaEditar] = useState(false);
  const [hojaAddEmpresa, setHojaAddEmpresa] = useState(false);
  const [pasarTicker, setPasarTicker] = useState<string | null>(null);

  const resumen = useResumenSeguimiento(true);
  const lista = resumen.data?.listas.find((l) => l.id === id);
  const borrado = useBorradoConDeshacer((lista?.items ?? []).map((tk) => `item:${tk}`));
  // Nombres de los precios del resumen: sin búsqueda por empresa.
  const nombres = nombresDePrecios(lista?.precios);
  const precios = preciosDeLista(lista?.precios);
  const hora = resumen.data?.hora_consulta ?? "";

  const textoFallo = (e: unknown) =>
    e instanceof ErrorApi ? t("seguimiento_error_generico") : e instanceof Error && e.message ? e.message : t("seguimiento_error_generico");

  const confirmarEliminarLista = () => {
    Alert.alert(t("seguimiento_borrar_t", { nombre: lista?.nombre ?? "" }), t("seguimiento_borrar_d"), [
      { text: t("app_mias_menu_cancelar"), style: "cancel" },
      {
        text: t("seguimiento_eliminar_lista"),
        style: "destructive",
        onPress: () => {
          void borrarLista
            .mutateAsync(id)
            .then(() => {
              aviso.mostrar({ texto: t("seguimiento_lista_eliminada") });
              setHojaEditar(false);
              router.back();
            })
            .catch((e: unknown) => aviso.mostrar({ texto: textoFallo(e) }));
        },
      },
    ]);
  };

  // Sin alerta: la empresa se oculta ya y el borrado sale a los 5 s si no se deshace.
  const quitarEmpresa = (ticker: string) => {
    borrado.empezar({
      clave: `item:${ticker}`,
      texto: t("seguimiento_empresa_quitada"),
      enviar: async () => {
        await quitarItem.mutateAsync({ listaId: id, ticker });
      },
      alFallar: (e) => aviso.mostrar({ texto: textoFallo(e) }),
    });
  };

  const alRefrescar = async () => {
    setRefrescando(true);
    try {
      await resumen.refetch();
    } finally {
      setRefrescando(false);
    }
  };

  const refresco = (
    <RefreshControl refreshing={refrescando} onRefresh={() => void alRefrescar()} tintColor={color.accent} />
  );

  if (resumen.isPending) {
    return (
      <PaginaDetalle titulo="">
        <Esqueleto alto={54} ancho="70%" />
        <Esqueleto alto={62} ancho="100%" />
        <Esqueleto alto={62} ancho="100%" />
        <Esqueleto alto={62} ancho="100%" />
      </PaginaDetalle>
    );
  }

  if (resumen.isError || !lista) {
    return (
      <PaginaDetalle titulo="" refreshControl={refresco}>
        <Vacio titulo={t("seguimiento_error_cargar")} />
        <Boton texto={t("seguimiento_reintentar")} onPress={() => void resumen.refetch()} />
      </PaginaDetalle>
    );
  }

  return (
    <PaginaDetalle titulo={lista.nombre} tituloAlBajar refreshControl={refresco}>
      <View style={styles.cabecera}>
        <Baldosa tipo="lista" tamano={54} />
        <View style={styles.cabeceraTextos}>
          <Text numberOfLines={1} style={[styles.nombre, { color: color.ink }]}>{lista.nombre}</Text>
          <Text numberOfLines={1} style={[styles.sub, { color: color.muted }]}>
            {t("seguimiento_lista_sub", {
              count: lista.items.filter((tk) => !borrado.estaOculta(`item:${tk}`)).length,
            })}
          </Text>
        </View>
        <MenuPuntos
          etiqueta={t("seguimiento_opciones")}
          acciones={[
            { texto: t("seguimiento_editar_lista"), sf: "pencil", onPress: () => setHojaEditar(true) },
            { texto: t("seguimiento_eliminar_lista"), destructiva: true, sf: "trash", onPress: confirmarEliminarLista },
          ]}
        />
      </View>

      <View style={styles.empCab}>
        <Text style={[styles.empCabTexto, { color: color.muted }]}>{t("seguimiento_empresa")}</Text>
        <Text style={[styles.empCabTexto, { color: color.muted }]}>{t("seguimiento_variacion_hoy")}</Text>
      </View>

      <View>
        {lista.items.filter((tk) => !borrado.estaOculta(`item:${tk}`)).map((ticker, i) => {
          const dato = precios[ticker.toUpperCase()];
          const hoy = dato?.hoy ?? null;
          return (
            <View
              key={ticker}
              style={[
                styles.fila,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
              ]}
            >
              <View style={styles.filaTextos}>
                <Text numberOfLines={1} style={[styles.filaNombre, { color: color.ink }]}>
                  {nombres[ticker.toUpperCase()] ?? ticker}
                </Text>
                <Text numberOfLines={1} style={[styles.filaSub, { color: color.muted }]}>
                  {dato?.precio != null
                    ? t("seguimiento_ticker_precio", { ticker, precio: dolares(dato.precio, locale) })
                    : ticker}
                </Text>
              </View>
              <Pildora
                solida
                tono={tonoPct(hoy)}
                texto={hoy === null ? "-" : porcentajeSeguimiento(hoy, 1, locale)}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t("seguimiento_pasar_a_cartera")}: ${nombres[ticker.toUpperCase()] ?? ticker}`}
                hitSlop={4}
                onPress={() => setPasarTicker(ticker)}
                style={({ pressed }) => [styles.pasar, pressed && styles.pulsada]}
              >
                <IconoPasar />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("seguimiento_quitar_empresa", { nombre: nombres[ticker.toUpperCase()] ?? ticker })}
                hitSlop={8}
                onPress={() => quitarEmpresa(ticker)}
                style={({ pressed }) => [styles.quitar, pressed && styles.pulsada]}
              >
                <IconoQuitar />
              </Pressable>
            </View>
          );
        })}
      </View>

      <View style={styles.espacioBoton}>
        <Boton texto={t("seguimiento_anadir_empresa")} onPress={() => setHojaAddEmpresa(true)} />
      </View>

      {hora ? (
        <Text style={[styles.pie, { color: color.muted }]}>
          {t("seguimiento_pie_vivo_hora", { hora })}
        </Text>
      ) : null}

      <HojaListaSeguimiento
        key={hojaEditar ? `editar-abierta-${lista.id}` : "editar-cerrada"}
        visible={hojaEditar}
        onCerrar={() => setHojaEditar(false)}
        lista={{ id: lista.id, nombre: lista.nombre }}
        onGuardada={() => setHojaEditar(false)}
        onEliminar={confirmarEliminarLista}
      />
      <HojaAnadirEmpresaSeguimiento
        key={hojaAddEmpresa ? "empresa-abierta" : "empresa-cerrada"}
        visible={hojaAddEmpresa}
        onCerrar={() => setHojaAddEmpresa(false)}
        listaId={id}
        existentes={lista.items}
      />
      <HojaAddPosicionSeguimiento
        key={pasarTicker ? `pasar-${pasarTicker}` : "pasar-cerrada"}
        visible={pasarTicker !== null}
        onCerrar={() => setPasarTicker(null)}
        carteras={resumen.data?.carteras ?? []}
        tickerInicial={pasarTicker}
        nombreInicial={pasarTicker ? (nombres[pasarTicker.toUpperCase()] ?? pasarTicker) : null}
      />
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  cabecera: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 6 },
  cabeceraTextos: { flex: 1, minWidth: 0 },
  nombre: { fontSize: 24, lineHeight: 30, fontWeight: "700", letterSpacing: -0.4 },
  sub: { fontSize: 15, lineHeight: 20, marginTop: 1 },
  empCab: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginTop: 26, marginBottom: 2 },
  empCabTexto: { fontSize: 13, lineHeight: 18 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  filaTextos: { flex: 1, minWidth: 0 },
  filaNombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  filaSub: { fontSize: 15, lineHeight: 20, marginTop: 1 },
  pie: { marginTop: 10, textAlign: "center", fontSize: 13, lineHeight: 18 },
  pasar: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  quitar: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -8 },
  pulsada: { opacity: 0.6 },
  espacioBoton: { marginTop: 18 },
});
