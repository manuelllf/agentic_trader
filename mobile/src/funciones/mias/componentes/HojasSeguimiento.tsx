import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import Svg, { Path } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { ErrorApi } from "@/compartido/api/Api";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Campo } from "@/compartido/ui/Campo";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { Escudo } from "@/compartido/ui/Escudo";
import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import { Hoja } from "@/compartido/ui/Hoja";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { Segmento } from "@/compartido/ui/Segmento";
import {
  useAnadirItemLista,
  useBuscarEmpresaSeguimiento,
  useConfirmarImportacion,
  useCrearCartera,
  useCrearCompra,
  useCrearLista,
  useCrearMovimiento,
  useEditarCartera,
  useEditarLista,
  useEditarMovimiento,
  usePrevisualizarImportacion,
} from "../consultas/seguimiento";
import {
  accionesTexto,
  claveErrorImportacion,
  claveMotivoImportacion,
  compraValida,
  dolares,
  dolaresConSigno,
  esFicheroImportable,
  estrategiasElegibles,
  fechaCorta,
  fechaEsValida,
  fechaLarga,
  fechaNoFutura,
  hoyNY,
  movimientoValido,
  nombreValido,
  normalizarNumero,
  textoNumero,
  ultimoDiaLaborableNY,
  ventaSinTener,
  type CompraApi,
  type EmpresaBusquedaSeguimientoApi,
  type FicheroImportacion,
  type ImportarResultadoApi,
  type PeriodoSerie,
  type PosicionApi,
  type PrevisualizacionImportacion,
  type TipoMovimiento,
} from "../modelo/seguimiento";
import type { EstrategiaApi } from "../modelo/tipos";
import { Baldosa } from "./ListaSeguimiento";
import { SelectorFecha } from "./SelectorFecha";

/** Texto del servidor si lo hay; el genérico solo cuando la API no manda detalle, como en la web. */
function textoError(error: unknown, generico: string): string {
  if (error instanceof ErrorApi) return generico;
  if (error instanceof Error && error.message) return error.message;
  return generico;
}

function MarcaCheck() {
  const { color } = useTema();
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke={color.accent} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function IconoBorrar({ tamano = 18 }: { tamano?: number }) {
  const { color } = useTema();
  return (
    <Svg width={tamano} height={tamano} viewBox="0 0 24 24">
      <Path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke={color.bad} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function Grupo({ children }: { children: ReactNode }) {
  const { color } = useTema();
  return <View style={[styles.grupo, { backgroundColor: color.surface }]}>{children}</View>;
}

function FilaOpcion({
  titulo,
  sub,
  izquierda,
  seleccionada = false,
  deshabilitada = false,
  peligro = false,
  alPulsar,
}: {
  titulo: string;
  sub?: string;
  izquierda?: ReactNode;
  seleccionada?: boolean;
  deshabilitada?: boolean;
  peligro?: boolean;
  alPulsar: () => void;
}) {
  const { color } = useTema();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: seleccionada, disabled: deshabilitada }}
      disabled={deshabilitada}
      onPress={alPulsar}
      style={({ pressed }) => [styles.filaOpcion, pressed && styles.pulsada, deshabilitada && styles.deshabilitada]}
    >
      {izquierda ?? <View style={styles.huecoIco} />}
      <View style={styles.filaTextos}>
        <Text numberOfLines={1} style={[styles.filaTitulo, { color: peligro ? color.bad : color.ink }]}>
          {titulo}
        </Text>
        {sub ? (
          <Text numberOfLines={2} style={[styles.filaSub, { color: color.muted }]}>
            {sub}
          </Text>
        ) : null}
      </View>
      {seleccionada ? <MarcaCheck /> : <View style={styles.huecoIco} />}
    </Pressable>
  );
}

function CampoFila({
  etiqueta,
  valor,
  alCambiar,
  placeholder,
  teclado,
  editable = true,
  izquierda = false,
}: {
  etiqueta: string;
  valor: string;
  alCambiar: (v: string) => void;
  placeholder?: string;
  teclado?: "decimal-pad" | "numbers-and-punctuation" | "default";
  editable?: boolean;
  izquierda?: boolean;
}) {
  const { color } = useTema();
  return (
    <View style={styles.campoFila}>
      <Text style={[styles.campoEtiqueta, { color: color.ink }]}>{etiqueta}</Text>
      <Campo
        value={valor}
        onChangeText={alCambiar}
        placeholder={placeholder}
        editable={editable}
        keyboardType={teclado ?? "default"}
        autoCorrect={false}
        returnKeyType="done"
        style={[styles.campoEntrada, izquierda ? styles.campoIzquierda : styles.campoDerecha, !editable && styles.campoBloqueado]}
      />
    </View>
  );
}

function CamposCompra({
  acciones,
  precio,
  fecha,
  alAcciones,
  alPrecio,
  alFecha,
  editable = true,
}: {
  acciones: string;
  precio: string;
  fecha: string;
  alAcciones: (v: string) => void;
  alPrecio: (v: string) => void;
  alFecha: (v: string) => void;
  editable?: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  return (
    <>
    <Grupo>
      <CampoFila
        etiqueta={t("seguimiento_campo_acciones")}
        valor={acciones}
        alCambiar={alAcciones}
        placeholder={t("seguimiento_ph_acciones")}
        teclado="decimal-pad"
        editable={editable}
      />
      <View style={styles.sepPadre}>
        <CampoFila
          etiqueta={t("seguimiento_campo_precio")}
          valor={precio}
          alCambiar={alPrecio}
          placeholder={t("seguimiento_ph_precio")}
          teclado="decimal-pad"
          editable={editable}
        />
      </View>
      <View style={styles.sepPadre}>
        <SelectorFecha
          etiqueta={t("seguimiento_fecha")}
          texto={fechaCorta(fecha, locale)}
          valor={fecha}
          hoy={hoyNY()}
          alCambiar={alFecha}
          deshabilitado={!editable}
        />
      </View>
    </Grupo>
    {fecha && fechaEsValida(fecha) && !fechaNoFutura(fecha) ? (
      <Text style={[styles.pieAyuda, { color: color.muted }]}>{t("seguimiento_fecha_no_bolsa")}</Text>
    ) : null}
    </>
  );
}

function ResultadosBusqueda({
  consulta,
  activa,
  excluir = [],
  alElegir,
}: {
  consulta: string;
  activa: boolean;
  excluir?: readonly string[];
  alElegir: (emp: EmpresaBusquedaSeguimientoApi) => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  const [q, setQ] = useState("");
  useEffect(() => {
    const espera = setTimeout(() => setQ(consulta.trim()), 200);
    return () => clearTimeout(espera);
  }, [consulta]);
  const busqueda = useBuscarEmpresaSeguimiento(activa ? q : "");
  if (!activa || !q) return null;
  if (busqueda.isPending) {
    // Esqueleto en vez de texto: la hoja no salta de alto al llegar la búsqueda.
    return (
      <View style={styles.esqueletos} accessibilityElementsHidden>
        <Esqueleto alto={56} ancho="100%" radio={14} />
        <Esqueleto alto={56} ancho="100%" radio={14} />
      </View>
    );
  }
  if (busqueda.isError) {
    return <Mensaje texto={t("seguimiento_error_generico")} />;
  }
  const excluidos = new Set(excluir.map((x) => x.toUpperCase()));
  const visibles = (busqueda.data ?? []).filter((e) => !excluidos.has(e.ticker.toUpperCase())).slice(0, 8);
  if (visibles.length === 0) {
    return <Text style={[styles.estadoBusqueda, { color: color.muted }]}>{t("seguimiento_sin_resultados")}</Text>;
  }
  return (
    <Grupo>
      {visibles.map((emp, i) => (
        <View key={emp.ticker} style={i > 0 ? styles.sepPadre : undefined}>
          <FilaOpcion
            titulo={emp.corto?.trim() || emp.nombre?.trim() || emp.ticker}
            sub={emp.ticker}
            alPulsar={() => alElegir(emp)}
          />
        </View>
      ))}
    </Grupo>
  );
}

function SelectorEstrategia({
  estrategias,
  valor,
  deshabilitada = false,
  alElegir,
}: {
  estrategias: readonly EstrategiaApi[];
  valor: string | null;
  deshabilitada?: boolean;
  alElegir: (id: string | null) => void;
}) {
  const t = useTranslations();
  const elegibles = estrategiasElegibles(estrategias);
  return (
    <Grupo>
      {elegibles.map((e, i) => (
        <View key={e.id} style={i > 0 ? styles.sepPadre : undefined}>
          <FilaOpcion
            titulo={e.nombre}
            sub={t("seguimiento_tuya")}
            izquierda={<Escudo nombre={e.nombre} valor={escudoDeApi(e.escudo)} baldosa tamano={34} />}
            seleccionada={valor === e.id}
            deshabilitada={deshabilitada}
            alPulsar={() => alElegir(e.id)}
          />
        </View>
      ))}
      <View style={elegibles.length > 0 ? styles.sepPadre : undefined}>
        <FilaOpcion
          titulo={t("seguimiento_solo_sp500")}
          sub={t("seguimiento_sin_estrategia")}
          seleccionada={valor === null}
          deshabilitada={deshabilitada}
          alPulsar={() => alElegir(null)}
        />
      </View>
    </Grupo>
  );
}

/** Hoja «¿Qué quieres crear?»: cartera, lista o importar operaciones. */
export function HojaCrearSeguimiento({
  visible,
  onCerrar,
  onElegir,
}: {
  visible: boolean;
  onCerrar: () => void;
  onElegir: (tipo: "cartera" | "lista" | "importar") => void;
}) {
  const t = useTranslations();
  const elegir = (tipo: "cartera" | "lista" | "importar") => {
    onCerrar();
    onElegir(tipo);
  };
  return (
    <Hoja visible={visible} titulo={t("seguimiento_que_crear")} accion={t("seguimiento_cerrar")} onCerrar={onCerrar}>
      <Grupo>
        <FilaOpcion
          titulo={t("seguimiento_cartera")}
          sub={t("seguimiento_cartera_sub_menu")}
          izquierda={<Baldosa tipo="cartera" tamano={34} />}
          alPulsar={() => elegir("cartera")}
        />
        <View style={styles.sepPadre}>
          <FilaOpcion
            titulo={t("seguimiento_lista")}
            sub={t("seguimiento_lista_sub_menu")}
            izquierda={<Baldosa tipo="lista" tamano={34} />}
            alPulsar={() => elegir("lista")}
          />
        </View>
        <View style={styles.sepPadre}>
          <FilaOpcion
            titulo={t("seguimiento_importar_titulo")}
            sub={t("seguimiento_importar_sub")}
            izquierda={<Baldosa tipo="importar" tamano={34} />}
            alPulsar={() => elegir("importar")}
          />
        </View>
      </Grupo>
    </Hoja>
  );
}

/** Hoja para crear o editar una cartera: nombre, estrategia enlazada y borrado en edición. */
export function HojaCarteraSeguimiento({
  visible,
  onCerrar,
  estrategias,
  cartera,
  onGuardada,
  onEliminar,
}: {
  visible: boolean;
  onCerrar: () => void;
  estrategias: readonly EstrategiaApi[];
  cartera: { id: string; nombre: string; estrategia_id: string | null } | null;
  onGuardada: (id: string) => void;
  onEliminar?: () => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  const aviso = useToast();
  const crear = useCrearCartera();
  const editar = useEditarCartera();
  const [nombre, setNombre] = useState(cartera?.nombre ?? "");
  const [estrategiaId, setEstrategiaId] = useState<string | null>(cartera?.estrategia_id ?? null);
  const [error, setError] = useState<string | null>(null);
  const esEdicion = Boolean(cartera);
  const enviando = crear.isPending || editar.isPending;
  const valido = nombreValido(nombre);

  const guardar = async () => {
    if (!valido || enviando) return;
    setError(null);
    const limpio = nombre.trim();
    try {
      let id = cartera?.id ?? "";
      if (cartera) {
        await editar.mutateAsync({ id: cartera.id, cambios: { nombre: limpio, estrategia_id: estrategiaId } });
        aviso.mostrar({ texto: t("seguimiento_nombre_cambiado") });
      } else {
        const creada = await crear.mutateAsync({ nombre: limpio, estrategiaId });
        id = creada.id;
        aviso.mostrar({ texto: t("seguimiento_crear_cartera_ok") });
      }
      onCerrar();
      onGuardada(id);
    } catch (e) {
      setError(textoError(e, t("seguimiento_error_generico")));
    }
  };

  return (
    <Hoja
      visible={visible}
      titulo={t(esEdicion ? "seguimiento_editar_cartera" : "seguimiento_nueva_cartera")}
      accion={t("seguimiento_cancelar")}
      onCerrar={onCerrar}
    >
      <Grupo>
        <CampoFila
          etiqueta={t("seguimiento_nombre")}
          valor={nombre}
          alCambiar={(v) => { setNombre(v); setError(null); }}
          placeholder={t("seguimiento_nombre_ph_cartera")}
          editable={!enviando}
          izquierda
        />
      </Grupo>
      <Text style={[styles.cabGrupo, { color: color.muted }]}>{t("seguimiento_comparar_con")}</Text>
      <SelectorEstrategia
        estrategias={estrategias}
        valor={estrategiaId}
        deshabilitada={enviando}
        alElegir={(id) => { setEstrategiaId(id); setError(null); }}
      />
      {esEdicion && onEliminar ? (
        <Grupo>
          <FilaOpcion
            titulo={t("seguimiento_eliminar_cartera")}
            sub={t("seguimiento_eliminar_cartera_d")}
            izquierda={<IconoBorrar tamano={20} />}
            peligro
            deshabilitada={enviando}
            alPulsar={onEliminar}
          />
        </Grupo>
      ) : null}
      <Mensaje texto={error} />
      <Boton
        texto={t(esEdicion ? "seguimiento_guardar" : "seguimiento_crear")}
        deshabilitado={!valido || enviando}
        onPress={() => void guardar()}
      />
    </Hoja>
  );
}

/** Hoja para crear, renombrar o eliminar una lista de seguimiento. */
export function HojaListaSeguimiento({
  visible,
  onCerrar,
  lista,
  onGuardada,
  onEliminar,
}: {
  visible: boolean;
  onCerrar: () => void;
  lista: { id: string; nombre: string } | null;
  onGuardada: (id: string) => void;
  onEliminar?: () => void;
}) {
  const t = useTranslations();
  const aviso = useToast();
  const crear = useCrearLista();
  const editar = useEditarLista();
  const [nombre, setNombre] = useState(lista?.nombre ?? "");
  const [error, setError] = useState<string | null>(null);
  const esEdicion = Boolean(lista);
  const enviando = crear.isPending || editar.isPending;
  const valido = nombreValido(nombre);

  const guardar = async () => {
    if (!valido || enviando) return;
    setError(null);
    const limpio = nombre.trim();
    try {
      let id = lista?.id ?? "";
      if (lista) {
        await editar.mutateAsync({ id: lista.id, nombre: limpio });
        aviso.mostrar({ texto: t("seguimiento_nombre_cambiado") });
      } else {
        const creada = await crear.mutateAsync(limpio);
        id = creada.id;
        aviso.mostrar({ texto: t("seguimiento_crear_lista_ok") });
      }
      onCerrar();
      onGuardada(id);
    } catch (e) {
      setError(textoError(e, t("seguimiento_error_generico")));
    }
  };

  return (
    <Hoja
      visible={visible}
      titulo={t(esEdicion ? "seguimiento_editar_lista" : "seguimiento_nueva_lista")}
      accion={t("seguimiento_cancelar")}
      onCerrar={onCerrar}
    >
      <Grupo>
        <CampoFila
          etiqueta={t("seguimiento_nombre")}
          valor={nombre}
          alCambiar={(v) => { setNombre(v); setError(null); }}
          placeholder={t("seguimiento_nombre_ph_lista")}
          editable={!enviando}
          izquierda
        />
      </Grupo>
      {esEdicion && onEliminar ? (
        <Grupo>
          <FilaOpcion
            titulo={t("seguimiento_eliminar_lista")}
            sub={t("seguimiento_borrar_d")}
            izquierda={<IconoBorrar tamano={20} />}
            peligro
            deshabilitada={enviando}
            alPulsar={onEliminar}
          />
        </Grupo>
      ) : null}
      <Mensaje texto={error} />
      <Boton
        texto={t(esEdicion ? "seguimiento_guardar" : "seguimiento_crear")}
        deshabilitado={!valido || enviando}
        onPress={() => void guardar()}
      />
    </Hoja>
  );
}

/** Hoja «Comparar con»: tocar una fila guarda la estrategia enlazada al momento, como en la web. */
export function HojaCompararSeguimiento({
  visible,
  onCerrar,
  carteraId,
  estrategias,
  estrategiaActual,
  onGuardada,
}: {
  visible: boolean;
  onCerrar: () => void;
  carteraId: string;
  estrategias: readonly EstrategiaApi[];
  estrategiaActual: string | null;
  onGuardada: () => void;
}) {
  const t = useTranslations();
  const aviso = useToast();
  const editar = useEditarCartera();
  const [error, setError] = useState<string | null>(null);

  const elegir = async (id: string | null) => {
    if (editar.isPending) return;
    if (id === estrategiaActual) {
      onCerrar();
      return;
    }
    setError(null);
    try {
      await editar.mutateAsync({ id: carteraId, cambios: { estrategia_id: id } });
      aviso.mostrar({ texto: t("seguimiento_estrategia_actualizada") });
      onCerrar();
      onGuardada();
    } catch (e) {
      setError(textoError(e, t("seguimiento_error_generico")));
    }
  };

  return (
    <Hoja visible={visible} titulo={t("seguimiento_comparar_con")} accion={t("seguimiento_cerrar")} onCerrar={onCerrar}>
      <SelectorEstrategia
        estrategias={estrategias}
        valor={estrategiaActual}
        deshabilitada={editar.isPending}
        alElegir={(id) => void elegir(id)}
      />
      <Mensaje texto={error} />
    </Hoja>
  );
}

/** Hoja «Periodo de la curva»: inicio, último mes o última semana, con la elegida marcada. */
export function HojaPeriodoSeguimiento({
  visible,
  onCerrar,
  periodo,
  fechaInicio,
  onElegir,
}: {
  visible: boolean;
  onCerrar: () => void;
  periodo: PeriodoSerie;
  fechaInicio: string | null;
  onElegir: (periodo: PeriodoSerie) => void;
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const opciones: { valor: PeriodoSerie; titulo: string; sub: string }[] = [
    {
      valor: "total",
      titulo: t("seguimiento_periodo_inicio"),
      sub: fechaInicio
        ? t("seguimiento_periodo_inicio_sub", { fecha: fechaLarga(fechaInicio, locale) })
        : t("seguimiento_periodo_inicio_sub_todo"),
    },
    { valor: "mes", titulo: t("seguimiento_periodo_mes"), sub: t("seguimiento_periodo_mes_sub") },
    { valor: "semana", titulo: t("seguimiento_periodo_semana"), sub: t("seguimiento_periodo_semana_sub") },
  ];
  return (
    <Hoja visible={visible} titulo={t("seguimiento_periodo_titulo")} accion={t("seguimiento_cerrar")} onCerrar={onCerrar}>
      <Grupo>
        {opciones.map((op, i) => (
          <View key={op.valor} style={i > 0 ? styles.sepPadre : undefined}>
            <FilaOpcion
              titulo={op.titulo}
              sub={op.sub}
              seleccionada={periodo === op.valor}
              alPulsar={() => { onElegir(op.valor); onCerrar(); }}
            />
          </View>
        ))}
      </Grupo>
      <Text style={[styles.pieAyuda, { color: color.muted }]}>{t("seguimiento_periodo_pie")}</Text>
    </Hoja>
  );
}

/** Hoja «Añadir posición»: buscador del catálogo y primera compra, como en la web. */
export function HojaAddPosicionSeguimiento({
  visible,
  onCerrar,
  carteraId,
  carteras,
  tickerInicial,
  nombreInicial,
}: {
  visible: boolean;
  onCerrar: () => void;
  carteraId?: string;
  carteras?: readonly { id: string; nombre: string }[];
  tickerInicial?: string | null;
  nombreInicial?: string | null;
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const aviso = useToast();
  const crearCompra = useCrearCompra();
  const [consulta, setConsulta] = useState(nombreInicial ?? tickerInicial ?? "");
  const [ticker, setTicker] = useState<string | null>(tickerInicial ?? null);
  const [carteraSel, setCarteraSel] = useState<string | null>(carteraId ?? carteras?.[0]?.id ?? null);
  const carteraEfectiva = carteras ? carteraSel : (carteraId ?? null);
  const [acciones, setAcciones] = useState("");
  const [precio, setPrecio] = useState("");
  const [fecha, setFecha] = useState(ultimoDiaLaborableNY());
  const [error, setError] = useState<string | null>(null);
  const enviando = crearCompra.isPending;
  const valido = Boolean(ticker) && Boolean(carteraEfectiva) && compraValida(acciones, precio, fecha, locale);

  const elegir = (emp: EmpresaBusquedaSeguimientoApi) => {
    setTicker(emp.ticker);
    setConsulta(emp.corto?.trim() || emp.nombre?.trim() || emp.ticker);
    setError(null);
  };

  const guardar = async () => {
    if (!ticker || !carteraEfectiva || !valido || enviando) return;
    const accionesNorm = normalizarNumero(acciones, locale);
    const precioNorm = normalizarNumero(precio, locale);
    if (accionesNorm === null || precioNorm === null) return;
    setError(null);
    try {
      await crearCompra.mutateAsync({ carteraId: carteraEfectiva, datos: { ticker, acciones: accionesNorm, precio: precioNorm, fecha } });
      aviso.mostrar({ texto: t("seguimiento_posicion_anadida") });
      onCerrar();
    } catch (e) {
      setError(textoError(e, t("seguimiento_error_generico")));
    }
  };

  return (
    <Hoja
      visible={visible}
      titulo={t("seguimiento_anadir_posicion")}
      accion={t("seguimiento_cancelar")}
      onCerrar={onCerrar}
    >
      {carteras ? (
        <>
          <Text style={[styles.cabGrupo, { color: color.muted }]}>{t("seguimiento_cartera")}</Text>
          {carteras.length === 0 ? (
            <Text style={[styles.pieAyuda, { color: color.muted }]}>{t("seguimiento_pasar_sin_carteras")}</Text>
          ) : (
            <Grupo>
              {carteras.map((c, i) => (
                <View key={c.id} style={i > 0 ? styles.sepPadre : undefined}>
                  <FilaOpcion
                    titulo={c.nombre}
                    izquierda={<Baldosa tipo="cartera" tamano={34} />}
                    seleccionada={carteraSel === c.id}
                    deshabilitada={enviando}
                    alPulsar={() => { setCarteraSel(c.id); setError(null); }}
                  />
                </View>
              ))}
            </Grupo>
          )}
        </>
      ) : null}
      <Grupo>
        <CampoFila
          etiqueta={t("seguimiento_empresa")}
          valor={consulta}
          alCambiar={(v) => { setConsulta(v); setTicker(null); setError(null); }}
          placeholder={t("seguimiento_buscar_ph")}
          editable={!enviando}
          izquierda
        />
      </Grupo>
      <ResultadosBusqueda consulta={consulta} activa={ticker === null} alElegir={elegir} />
      <CamposCompra
        acciones={acciones}
        precio={precio}
        fecha={fecha}
        alAcciones={(v) => { setAcciones(v); setError(null); }}
        alPrecio={(v) => { setPrecio(v); setError(null); }}
        alFecha={(v) => { setFecha(v); setError(null); }}
        editable={!enviando}
      />
      <Mensaje texto={error} />
      <Boton texto={t("seguimiento_anadir")} deshabilitado={!valido || enviando} onPress={() => void guardar()} />
    </Hoja>
  );
}

/** Hoja «Registrar operación»: compra, venta o dividendo, con empresa fijada o buscador. */
export function HojaMovimientoSeguimiento({
  visible,
  onCerrar,
  carteraId,
  ticker: tickerFijo,
  nombre: nombreFijo,
  accionesDisponibles: disponiblesProp,
  precioMedio: precioMedioProp,
  posiciones,
}: {
  visible: boolean;
  onCerrar: () => void;
  carteraId: string;
  ticker?: string | null;
  nombre?: string;
  accionesDisponibles?: number | null;
  precioMedio?: number | null;
  posiciones?: readonly PosicionApi[];
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const aviso = useToast();
  const crearMovimiento = useCrearMovimiento();
  const [tipo, setTipo] = useState<TipoMovimiento>("compra");
  const [consulta, setConsulta] = useState(nombreFijo ?? tickerFijo ?? "");
  const [ticker, setTicker] = useState<string | null>(tickerFijo ?? null);
  const [acciones, setAcciones] = useState("");
  const [precio, setPrecio] = useState("");
  const [importe, setImporte] = useState("");
  const [fecha, setFecha] = useState(ultimoDiaLaborableNY());
  const [error, setError] = useState<string | null>(null);
  const enviando = crearMovimiento.isPending;
  // Sin ticker fijo, lo disponible y el medio salen de la posición elegida en el buscador.
  const posicionElegida = ticker && posiciones
    ? posiciones.find((p) => p.ticker.toUpperCase() === ticker.toUpperCase()) ?? null
    : null;
  const accionesDisponibles = disponiblesProp != null
    ? disponiblesProp
    : posicionElegida && !posicionElegida.cerrada ? Number(posicionElegida.acciones) : null;
  const precioMedioUsar = precioMedioProp != null
    ? precioMedioProp
    : posicionElegida ? Number(posicionElegida.precio_medio) : null;
  const accionesNum = Number(normalizarNumero(acciones, locale) ?? NaN);
  const superaVenta = tipo === "venta"
    && accionesDisponibles != null
    && Number.isFinite(accionesNum)
    && accionesNum > accionesDisponibles;
  // Vender lo que no se tiene no sale en el servidor: se bloquea aquí con su mensaje.
  const sinTener = ventaSinTener({
    tipo, ticker, disponiblesProp, posiciones, posicionElegida,
  });
  const valido = Boolean(ticker) && !superaVenta && !sinTener
    && movimientoValido(tipo, { acciones, precio, importe, fecha }, locale);
  const estimadoVenta = tipo === "venta" && precioMedioUsar != null
    && Number.isFinite(accionesNum) && accionesNum > 0
    ? accionesNum * (Number(normalizarNumero(precio, locale) ?? NaN) - precioMedioUsar)
    : null;

  const elegir = (emp: EmpresaBusquedaSeguimientoApi) => {
    setTicker(emp.ticker);
    setConsulta(emp.corto?.trim() || emp.nombre?.trim() || emp.ticker);
    setError(null);
  };

  const guardar = async () => {
    if (!ticker || !valido || enviando) return;
    setError(null);
    try {
      const datos = tipo === "dividendo"
        ? { tipo, ticker, importe: normalizarNumero(importe, locale) ?? "", fecha }
        : {
          tipo,
          ticker,
          acciones: normalizarNumero(acciones, locale) ?? "",
          precio: normalizarNumero(precio, locale) ?? "",
          fecha,
        };
      await crearMovimiento.mutateAsync({ carteraId, datos });
      aviso.mostrar({
        texto: t(tipo === "venta"
          ? "seguimiento_venta_registrada"
          : tipo === "dividendo"
            ? "seguimiento_dividendo_registrado"
            : "seguimiento_compra_registrada"),
      });
      onCerrar();
    } catch (e) {
      setError(textoError(e, t("seguimiento_error_generico")));
    }
  };

  return (
    <Hoja
      visible={visible}
      titulo={t(tickerFijo ? "seguimiento_registrar_operacion" : "seguimiento_nueva_operacion")}
      accion={t("seguimiento_cancelar")}
      onCerrar={onCerrar}
    >
      {tickerFijo ? (
        <Text style={[styles.frase, { color: color.ink2 }]}>{nombreFijo || tickerFijo}</Text>
      ) : (
        <>
          <Grupo>
            <CampoFila
              etiqueta={t("seguimiento_empresa")}
              valor={consulta}
              alCambiar={(v) => { setConsulta(v); setTicker(null); setError(null); }}
              placeholder={t("seguimiento_buscar_ph")}
              editable={!enviando}
              izquierda
            />
          </Grupo>
          <ResultadosBusqueda consulta={consulta} activa={ticker === null} alElegir={elegir} />
        </>
      )}
      <Segmento
        compacto
        estilo={styles.segmentoTipo}
        valor={tipo}
        alElegir={(v) => { setTipo(v); setError(null); }}
        opciones={[
          { valor: "compra", texto: t("seguimiento_tipo_compra") },
          { valor: "venta", texto: t("seguimiento_tipo_venta") },
          { valor: "dividendo", texto: t("seguimiento_tipo_dividendo") },
        ]}
      />
      {tipo === "dividendo" ? (
        <>
          <Grupo>
            <CampoFila
              etiqueta={t("seguimiento_campo_importe")}
              valor={importe}
              alCambiar={(v) => { setImporte(v); setError(null); }}
              placeholder={t("seguimiento_ph_precio")}
              teclado="decimal-pad"
              editable={!enviando}
            />
            <View style={styles.sepPadre}>
              <SelectorFecha
                etiqueta={t("seguimiento_fecha")}
                texto={fechaCorta(fecha, locale)}
                valor={fecha}
                hoy={hoyNY()}
                alCambiar={(v) => { setFecha(v); setError(null); }}
                deshabilitado={enviando}
              />
            </View>
          </Grupo>
          {fecha && fechaEsValida(fecha) && !fechaNoFutura(fecha) ? (
            <Text style={[styles.pieAyuda, { color: color.muted }]}>{t("seguimiento_fecha_no_bolsa")}</Text>
          ) : null}
          <Text style={[styles.pieAyuda, { color: color.muted }]}>{t("seguimiento_dividendo_ayuda")}</Text>
        </>
      ) : (
        <>
          <CamposCompra
            acciones={acciones}
            precio={precio}
            fecha={fecha}
            alAcciones={(v) => { setAcciones(v); setError(null); }}
            alPrecio={(v) => { setPrecio(v); setError(null); }}
            alFecha={(v) => { setFecha(v); setError(null); }}
            editable={!enviando}
          />
          {tipo === "venta" && estimadoVenta !== null && Number.isFinite(estimadoVenta) ? (
            <Grupo>
              <View style={styles.filaDato}>
                <Text style={[styles.campoEtiqueta, { color: color.ink }]}>{t("seguimiento_resultado_realizado")}</Text>
                <Text style={[styles.filaValor, { color: color.ink }]}>{dolaresConSigno(estimadoVenta, locale)}</Text>
              </View>
            </Grupo>
          ) : null}
          <Text style={[styles.pieAyuda, { color: color.muted }]}>
            {tipo === "venta"
              ? (accionesDisponibles != null && accionesDisponibles > 0
                ? t("seguimiento_venta_ayuda", { acciones: accionesTexto(accionesDisponibles, locale) })
                : t("seguimiento_venta_sin_acciones"))
              : t("seguimiento_compra_ayuda")}
          </Text>
        </>
      )}
      {superaVenta && accionesDisponibles != null ? (
        <Mensaje texto={t("seguimiento_venta_supera", { acciones: accionesTexto(accionesDisponibles, locale) })} />
      ) : null}
      <Mensaje texto={error} />
      <Boton texto={t("seguimiento_anadir")} deshabilitado={!valido || enviando} onPress={() => void guardar()} />
    </Hoja>
  );
}

/** Hoja «Editar movimiento» con campos precargados, guardar y eliminar en rojo. */
export function HojaEditarMovimientoSeguimiento({
  visible,
  onCerrar,
  carteraId,
  compra,
  nombre,
  onEliminar,
}: {
  visible: boolean;
  onCerrar: () => void;
  carteraId: string;
  compra: CompraApi | null;
  nombre: string;
  onEliminar?: (compra: CompraApi) => void;
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const aviso = useToast();
  const editarMovimiento = useEditarMovimiento();
  const tipoMov: TipoMovimiento = (compra?.tipo as TipoMovimiento | undefined) ?? "compra";
  const esDividendo = tipoMov === "dividendo";
  const [acciones, setAcciones] = useState(() => (compra?.acciones != null ? textoNumero(compra.acciones, locale) : ""));
  const [precio, setPrecio] = useState(() => (compra?.precio != null ? textoNumero(compra.precio, locale) : ""));
  const [importe, setImporte] = useState(() => (compra?.importe != null ? textoNumero(compra.importe, locale) : ""));
  const [fecha, setFecha] = useState(() => compra?.fecha ?? ultimoDiaLaborableNY());
  const [error, setError] = useState<string | null>(null);
  const enviando = editarMovimiento.isPending;
  const valido = movimientoValido(tipoMov, { acciones, precio, importe, fecha }, locale);

  const guardar = async () => {
    if (!compra || !valido || enviando) return;
    setError(null);
    try {
      const datos = esDividendo
        ? { importe: normalizarNumero(importe, locale) ?? "", fecha }
        : {
          acciones: normalizarNumero(acciones, locale) ?? "",
          precio: normalizarNumero(precio, locale) ?? "",
          fecha,
        };
      await editarMovimiento.mutateAsync({ carteraId, movId: compra.id, datos });
      aviso.mostrar({ texto: t("seguimiento_movimiento_actualizado") });
      onCerrar();
    } catch (e) {
      setError(textoError(e, t("seguimiento_error_generico")));
    }
  };

  return (
    <Hoja
      visible={visible}
      titulo={t(esDividendo
        ? "seguimiento_editar_dividendo"
        : tipoMov === "venta"
          ? "seguimiento_editar_venta"
          : "seguimiento_editar_compra")}
      accion={t("seguimiento_cancelar")}
      onCerrar={onCerrar}
    >
      <Text style={[styles.frase, { color: color.ink2 }]}>{nombre}</Text>
      {esDividendo ? (
        <>
          <Grupo>
            <CampoFila
              etiqueta={t("seguimiento_campo_importe")}
              valor={importe}
              alCambiar={(v) => { setImporte(v); setError(null); }}
              placeholder={t("seguimiento_ph_precio")}
              teclado="decimal-pad"
              editable={!enviando}
            />
            <View style={styles.sepPadre}>
              <SelectorFecha
                etiqueta={t("seguimiento_fecha")}
                texto={fechaCorta(fecha, locale)}
                valor={fecha}
                hoy={hoyNY()}
                alCambiar={(v) => { setFecha(v); setError(null); }}
                deshabilitado={enviando}
              />
            </View>
          </Grupo>
          {fecha && fechaEsValida(fecha) && !fechaNoFutura(fecha) ? (
            <Text style={[styles.pieAyuda, { color: color.muted }]}>{t("seguimiento_fecha_no_bolsa")}</Text>
          ) : null}
        </>
      ) : (
        <CamposCompra
          acciones={acciones}
          precio={precio}
          fecha={fecha}
          alAcciones={(v) => { setAcciones(v); setError(null); }}
          alPrecio={(v) => { setPrecio(v); setError(null); }}
          alFecha={(v) => { setFecha(v); setError(null); }}
          editable={!enviando}
        />
      )}
      {compra && onEliminar ? (
        <Grupo>
          <FilaOpcion
            titulo={t("seguimiento_eliminar_movimiento")}
            sub={t("seguimiento_eliminar_movimiento_sub")}
            izquierda={<IconoBorrar tamano={20} />}
            peligro
            deshabilitada={enviando}
            alPulsar={() => onEliminar(compra)}
          />
        </Grupo>
      ) : null}
      <Mensaje texto={error} />
      <Boton texto={t("seguimiento_guardar")} deshabilitado={!valido || enviando} onPress={() => void guardar()} />
    </Hoja>
  );
}

/** Hoja «Añadir empresa» para una lista: buscar en el catálogo y añadir al tocar. */
export function HojaAnadirEmpresaSeguimiento({
  visible,
  onCerrar,
  listaId,
  existentes,
}: {
  visible: boolean;
  onCerrar: () => void;
  listaId: string;
  existentes: readonly string[];
}) {
  const t = useTranslations();
  const aviso = useToast();
  const anadir = useAnadirItemLista();
  const [consulta, setConsulta] = useState("");
  const [error, setError] = useState<string | null>(null);

  const elegir = async (emp: EmpresaBusquedaSeguimientoApi) => {
    if (anadir.isPending) return;
    setError(null);
    try {
      await anadir.mutateAsync({ listaId, ticker: emp.ticker });
      aviso.mostrar({ texto: t("seguimiento_empresa_anadida") });
      onCerrar();
    } catch (e) {
      setError(textoError(e, t("seguimiento_error_generico")));
    }
  };

  return (
    <Hoja
      visible={visible}
      titulo={t("seguimiento_anadir_empresa")}
      accion={t("seguimiento_cerrar")}
      onCerrar={onCerrar}
    >
      <Grupo>
        <CampoFila
          etiqueta={t("seguimiento_empresa")}
          valor={consulta}
          alCambiar={(v) => { setConsulta(v); setError(null); }}
          placeholder={t("seguimiento_buscar_empresa_ph")}
          editable={!anadir.isPending}
          izquierda
        />
      </Grupo>
      <ResultadosBusqueda
        consulta={consulta}
        activa={!anadir.isPending}
        excluir={existentes}
        alElegir={(emp) => void elegir(emp)}
      />
      <Mensaje texto={error} />
    </Hoja>
  );
}

function FilaPrevia({ titulo, sub, valor }: { titulo: string; sub?: string; valor?: string }) {
  const { color } = useTema();
  return (
    <View style={styles.filaPrevia}>
      <View style={styles.filaTextos}>
        <Text numberOfLines={2} style={[styles.filaTitulo, { color: color.ink }]}>
          {titulo}
        </Text>
        {sub ? (
          <Text numberOfLines={2} style={[styles.filaSub, { color: color.muted }]}>
            {sub}
          </Text>
        ) : null}
      </View>
      {valor ? (
        <Text style={[styles.filaValor, { color: color.ink }]}>{valor}</Text>
      ) : null}
    </View>
  );
}

// El selector del sistema limita los tipos sin pedir permisos de almacenamiento.
const TIPOS_FICHERO_IMPORTABLE = [
  "text/csv",
  "text/comma-separated-values",
  "application/csv",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];

/** Hoja «Importar operaciones»: fichero del sistema, vista previa, destino y confirmación. */
export function HojaImportarSeguimiento({
  visible,
  onCerrar,
  carteras,
  onVerCartera,
}: {
  visible: boolean;
  onCerrar: () => void;
  carteras?: readonly { id: string; nombre: string }[];
  onVerCartera: (carteraId: string) => void;
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const aviso = useToast();
  const previsualizar = usePrevisualizarImportacion();
  const confirmarImportacion = useConfirmarImportacion();
  const [archivo, setArchivo] = useState<string | null>(null);
  const [ficheroSel, setFicheroSel] = useState<FicheroImportacion | null>(null);
  const [prev, setPrev] = useState<PrevisualizacionImportacion | null>(null);
  const [nombre, setNombre] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ImportarResultadoApi | null>(null);
  const [destino, setDestino] = useState<string>("nueva");
  const cargando = previsualizar.isPending;
  const enviando = confirmarImportacion.isPending;
  const nombreEfectivo = (nombre ?? t("seguimiento_cartera_importada")).trim();
  const destinoCarteraId = destino === "nueva" ? null : destino;
  const nombreListo = destinoCarteraId !== null || nombreEfectivo.length > 0;
  const puedeImportar = Boolean(
    prev && !prev.error && prev.filas_ok.length > 0 && nombreListo && !cargando && !enviando,
  );

  const leerPrevista = async (fichero: FicheroImportacion, carteraIdDestino: string | null) => {
    try {
      const leido = await previsualizar.mutateAsync({ fichero, carteraId: carteraIdDestino });
      setPrev(leido);
      if (leido.error) setError(t(claveErrorImportacion(leido.error)));
    } catch (e) {
      setError(textoError(e, t("seguimiento_error_generico")));
    }
  };

  const elegirDestino = (nuevoDestino: string) => {
    setDestino(nuevoDestino);
    setError(null);
    // Al cambiar el destino hay que reproyectar: la vista previa contrasta con esa cartera.
    if (ficheroSel && prev && nuevoDestino !== destino) {
      setPrev(null);
      void leerPrevista(ficheroSel, nuevoDestino === "nueva" ? null : nuevoDestino);
    }
  };

  const elegirFichero = async () => {
    if (cargando || enviando) return;
    setError(null);
    let elegido: DocumentPicker.DocumentPickerResult;
    try {
      elegido = await DocumentPicker.getDocumentAsync({
        type: TIPOS_FICHERO_IMPORTABLE,
        multiple: false,
        copyToCacheDirectory: true,
      });
    } catch (e) {
      setError(textoError(e, t("seguimiento_error_generico")));
      return;
    }
    if (elegido.canceled || !elegido.assets?.[0]) return;
    const asset = elegido.assets[0];
    if (!esFicheroImportable(asset.name)) {
      setError(t(claveErrorImportacion("formato")));
      return;
    }
    const fichero: FicheroImportacion = {
      name: asset.name,
      contenido: new File(asset.uri),
    };
    setArchivo(asset.name);
    setFicheroSel(fichero);
    setPrev(null);
    setResultado(null);
    setError(null);
    await leerPrevista(fichero, destinoCarteraId);
  };

  const confirmar = async () => {
    if (!prev || !puedeImportar || enviando) return;
    setError(null);
    try {
      const r = await confirmarImportacion.mutateAsync({ nombre: nombreEfectivo, filas: prev.filas_ok, carteraId: destinoCarteraId });
      setResultado(r);
      aviso.mostrar({ texto: t("seguimiento_importar_resultado", { importadas: r.importadas }) });
    } catch (e) {
      setError(textoError(e, t("seguimiento_error_generico")));
    }
  };

  return (
    <Hoja
      visible={visible}
      titulo={t("seguimiento_importar_titulo")}
      accion={t(resultado ? "seguimiento_cerrar" : "seguimiento_cancelar")}
      onCerrar={onCerrar}
    >
      {resultado ? (
        <>
          <Text style={[styles.frase, { color: color.ink2 }]}>
            {t("seguimiento_importar_resultado", { importadas: resultado.importadas })}
          </Text>
          {resultado.rechazadas.length > 0 ? (
            <>
              <Text style={[styles.cuentaError, { color: color.bad }]}>
                {t("seguimiento_importar_rechazadas", { count: resultado.rechazadas.length })}
              </Text>
              <Grupo>
                {resultado.rechazadas.map((r, i) => (
                  <View key={`${r.fila}-${r.motivo}`} style={i > 0 ? styles.sepPadre : undefined}>
                    <FilaPrevia
                      titulo={t(claveMotivoImportacion(r.motivo))}
                      sub={`${t("seguimiento_importar_fila", { fila: r.fila })}${r.contenido ? ` · ${r.contenido}` : ""}`}
                    />
                  </View>
                ))}
              </Grupo>
            </>
          ) : null}
          {(resultado.omitidas?.length ?? 0) > 0 ? (
            <>
              <Text style={[styles.cuenta, { color: color.ink2 }]}>
                {t("seguimiento_importar_omitidas", { count: resultado.omitidas.length })}
              </Text>
              <Grupo>
                {resultado.omitidas.map((r, i) => (
                  <View key={`omit-${r.fila}-${r.motivo}`} style={i > 0 ? styles.sepPadre : undefined}>
                    <FilaPrevia
                      titulo={t(claveMotivoImportacion(r.motivo))}
                      sub={`${t("seguimiento_importar_fila", { fila: r.fila })}${r.contenido ? ` · ${r.contenido}` : ""}`}
                    />
                  </View>
                ))}
              </Grupo>
            </>
          ) : null}
          {resultado.cartera_id ? (
            <Boton
              texto={t("seguimiento_importar_ver_cartera")}
              onPress={() => onVerCartera(resultado.cartera_id as string)}
            />
          ) : (
            <Boton texto={t("seguimiento_cerrar")} onPress={onCerrar} />
          )}
        </>
      ) : (
        <>
          <Text style={[styles.frase, { color: color.ink2 }]}>{t("seguimiento_importar_frase_v3")}</Text>
          <Grupo>
            <FilaOpcion
              titulo={archivo ?? t("seguimiento_importar_elegir")}
              sub={t("seguimiento_importar_fichero")}
              izquierda={<Baldosa tipo="importar" tamano={34} />}
              deshabilitada={cargando || enviando}
              alPulsar={() => void elegirFichero()}
            />
          </Grupo>
          {cargando ? (
            <View style={styles.esqueletos} accessibilityElementsHidden>
              <Esqueleto alto={56} ancho="100%" radio={14} />
            </View>
          ) : null}
          <Mensaje texto={error} />
          {prev && !prev.error ? (
            <>
              <Text style={[styles.cabGrupo, { color: color.muted }]}>{t("seguimiento_importar_leido")}</Text>
              <Text style={[styles.cuenta, { color: color.ink2 }]}>
                {`${t("seguimiento_importar_ok", { count: prev.filas_ok.length })} ${t("seguimiento_importar_ok_detalle", {
                  compras: prev.filas_ok.filter((f) => (f.tipo ?? "compra") === "compra").length,
                  ventas: prev.filas_ok.filter((f) => f.tipo === "venta").length,
                  dividendos: prev.filas_ok.filter((f) => f.tipo === "dividendo").length,
                })}`}
              </Text>
              {prev.filas_ok.length > 0 ? (
                <Grupo>
                  {prev.filas_ok.map((f, i) => {
                    const tipoF = f.tipo ?? "compra";
                    return (
                      <View key={`ok-${f.fila}-${f.ticker}`} style={i > 0 ? styles.sepPadre : undefined}>
                        <FilaPrevia
                          titulo={tipoF === "dividendo"
                            ? t("seguimiento_importar_fila_ok_titulo_dividendo", { ticker: f.ticker })
                            : tipoF === "venta"
                              ? t("seguimiento_importar_fila_ok_titulo_venta", {
                                ticker: f.ticker, texto: accionesTexto(f.acciones, locale),
                              })
                              : t("seguimiento_importar_fila_ok_titulo", {
                                ticker: f.ticker,
                                acciones: Number(f.acciones), texto: accionesTexto(f.acciones, locale),
                              })}
                          sub={tipoF === "dividendo"
                            ? t("seguimiento_importar_fila_ok_sub_div", { fecha: fechaCorta(f.fecha, locale) })
                            : t("seguimiento_importar_fila_ok_sub", {
                              fecha: fechaCorta(f.fecha, locale),
                              precio: dolares(Number(f.precio), locale),
                            })}
                          valor={tipoF === "dividendo"
                            ? dolaresConSigno(Number(f.importe ?? 0), locale)
                            : dolares(Number(f.acciones) * Number(f.precio), locale)}
                        />
                      </View>
                    );
                  })}
                </Grupo>
              ) : null}
              {(prev.omitidas?.length ?? 0) > 0 ? (
                <>
                  <Text style={[styles.cuenta, { color: color.ink2 }]}>
                    {t("seguimiento_importar_omitidas", { count: prev.omitidas!.length })}
                  </Text>
                  <Grupo>
                    {prev.omitidas!.map((f, i) => (
                      <View key={`omit-${f.fila}-${f.motivo}`} style={i > 0 ? styles.sepPadre : undefined}>
                        <FilaPrevia
                          titulo={t(claveMotivoImportacion(f.motivo))}
                          sub={`${t("seguimiento_importar_fila", { fila: f.fila })}${f.contenido ? ` · ${f.contenido}` : ""}`}
                        />
                      </View>
                    ))}
                  </Grupo>
                </>
              ) : null}
              {prev.filas_error.length > 0 ? (
                <>
                  <Text style={[styles.cuentaError, { color: color.bad }]}>
                    {t("seguimiento_importar_errores", { count: prev.filas_error.length })}
                  </Text>
                  <Grupo>
                    {prev.filas_error.map((f, i) => (
                      <View key={`err-${f.fila}-${f.motivo}`} style={i > 0 ? styles.sepPadre : undefined}>
                        <FilaPrevia
                          titulo={t(claveMotivoImportacion(f.motivo))}
                          sub={`${t("seguimiento_importar_fila", { fila: f.fila })}${f.contenido ? ` · ${f.contenido}` : ""}`}
                        />
                      </View>
                    ))}
                  </Grupo>
                </>
              ) : null}
              {prev.duplicadas.length > 0 ? (
                <Text style={[styles.cuenta, { color: color.ink2 }]}>
                  {`${t("seguimiento_importar_duplicadas", { count: prev.duplicadas.length })} ${t("seguimiento_importar_duplicadas_filas", { filas: prev.duplicadas.join(", ") })}`}
                </Text>
              ) : null}
              {(prev.ya_importadas?.length ?? 0) > 0 ? (
                <Text style={[styles.cuenta, { color: color.ink2 }]}>
                  {t("seguimiento_importar_ya_importadas", {
                    count: prev.ya_importadas!.length,
                    filas: prev.ya_importadas!.join(", "),
                  })}
                </Text>
              ) : null}
              {prev.filas_ok.length === 0 ? (
                <Text style={[styles.cuenta, { color: color.ink2 }]}>{t("seguimiento_importar_ninguna")}</Text>
              ) : (
                <>
                  {carteras && carteras.length > 0 ? (
                    <>
                      <Text style={[styles.cabGrupo, { color: color.muted }]}>{t("seguimiento_importar_destino")}</Text>
                      <Grupo>
                        <FilaOpcion
                          titulo={t("seguimiento_importar_nueva")}
                          izquierda={<Baldosa tipo="importar" tamano={34} />}
                          seleccionada={destino === "nueva"}
                          deshabilitada={enviando}
                          alPulsar={() => elegirDestino("nueva")}
                        />
                        {carteras.map((c) => (
                          <View key={c.id} style={styles.sepPadre}>
                            <FilaOpcion
                              titulo={c.nombre}
                              izquierda={<Baldosa tipo="cartera" tamano={34} />}
                              seleccionada={destino === c.id}
                              deshabilitada={enviando}
                              alPulsar={() => elegirDestino(c.id)}
                            />
                          </View>
                        ))}
                      </Grupo>
                    </>
                  ) : null}
                  {destinoCarteraId === null ? (
                    <Grupo>
                      <CampoFila
                        etiqueta={t("seguimiento_importar_nombre_cartera")}
                        valor={nombre ?? t("seguimiento_cartera_importada")}
                        alCambiar={(v) => { setNombre(v.slice(0, 60)); setError(null); }}
                        editable={!enviando}
                        izquierda
                      />
                    </Grupo>
                  ) : null}
                </>
              )}
            </>
          ) : null}
          <Text style={[styles.pieAyuda, { color: color.muted }]}>{t("seguimiento_importar_ayuda_v3")}</Text>
          <Text style={[styles.pieAyuda, { color: color.muted }]}>{t("seguimiento_importar_ayuda_limites")}</Text>
          <Boton
            texto={t("seguimiento_importar_accion")}
            deshabilitado={!puedeImportar || enviando}
            onPress={() => void confirmar()}
          />
        </>
      )}
    </Hoja>
  );
}

const styles = StyleSheet.create({
  grupo: { borderRadius: 14, overflow: "hidden" },
  sepPadre: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(128,128,128,0.28)" },
  filaOpcion: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 8 },
  filaTextos: { flex: 1, minWidth: 0 },
  filaTitulo: { fontSize: 16, lineHeight: 21, fontWeight: "600" },
  filaSub: { fontSize: 14, lineHeight: 19, marginTop: 1 },
  huecoIco: { width: 34, height: 34 },
  pulsada: { opacity: 0.65 },
  deshabilitada: { opacity: 0.45 },
  campoFila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 12, paddingVertical: 4 },
  campoEtiqueta: { fontSize: 16, lineHeight: 21, flexShrink: 0, maxWidth: 150 },
  campoEntrada: { flex: 1, minWidth: 0 },
  campoIzquierda: { textAlign: "left" },
  campoDerecha: { textAlign: "right" },
  campoBloqueado: { opacity: 0.5 },
  cabGrupo: { fontSize: 13, lineHeight: 18 },
  frase: { fontSize: 16, lineHeight: 22 },
  filaPrevia: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 8 },
  filaValor: { fontSize: 16, lineHeight: 21, fontWeight: "700", fontVariant: ["tabular-nums"] },
  cuenta: { fontSize: 15, lineHeight: 20 },
  cuentaError: { fontSize: 15, lineHeight: 20 },
  segmentoTipo: { minHeight: 36, marginVertical: 6 },
  filaDato: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 8 },
  pieAyuda: { fontSize: 13, lineHeight: 18 },
  estadoBusqueda: { fontSize: 15, lineHeight: 20, paddingHorizontal: 4 },
  esqueletos: { gap: 10 },
});
