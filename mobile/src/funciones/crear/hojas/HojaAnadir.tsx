import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Hoja } from "@/compartido/ui/Hoja";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { useEnviarIntencion } from "../consultas/crear";
import { CajaPalabras } from "../componentes/CajaPalabras";
import { paramsPorDefecto } from "../modelo/cartera";
import { cifra, type Idioma } from "../modelo/receta";
import type { Catalogo, Mercado, ReglaCatalogo, ReglaElegida } from "../modelo/tipos";

// El orden de la maqueta.
const ORDEN_GRUPOS = ["tamano", "deuda", "precio", "dividendo", "crecimiento", "rentabilidad", "riesgo", "propiedad", "empresas", "sectores", "temas", "excluir"];
const GRUPOS_NUEVOS: Record<string, string> = {
  empresas: "app_crear_grupo_empresas",
  temas: "app_crear_grupo_temas",
  excluir: "app_crear_grupo_excluir",
};

function prefijoComun(a: string, b: string) {
  let n = 0;
  const max = Math.min(a.length, b.length);
  while (n < max && a[n] === b[n]) n += 1;
  return n;
}

function coincide(texto: string, palabras: string[], token: string) {
  if (texto.includes(token)) return true;
  if (token.length < 5) return false;
  return palabras.some((p) => prefijoComun(p, token) >= 5);
}

type Props = {
  visible: boolean;
  catalogo: Catalogo;
  mercado: Mercado | null;
  reglas: ReglaElegida[];
  alCerrar: () => void;
  alAnadir: (regla: ReglaCatalogo, indiceNuevo: number) => void;
  alCambiarReglas: (reglas: ReglaElegida[], texto?: string) => void;
  alUsarPalabras: (frase: string) => void;
  quedan: number | null;
  enEstrategia?: boolean;
};

/** Hoja «Añadir regla» con buscador, grupos del catálogo ampliado y «Sugerir una medida» (maqueta HOJ.anadir). */
export function HojaAnadir({
  visible,
  catalogo,
  mercado,
  reglas,
  alCerrar,
  alAnadir,
  alCambiarReglas,
  alUsarPalabras,
  quedan,
  enEstrategia = false,
}: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const aviso = useToast();
  const enviarIntencion = useEnviarIntencion();

  const [busca, setBusca] = useState("");
  const [consulta, setConsulta] = useState("");
  const [modo, setModo] = useState<"buscar" | "palabras">("buscar");
  const [textoPalabras, setTextoPalabras] = useState("");
  const [modoMedida, setModoMedida] = useState(false);
  const [textoMedida, setTextoMedida] = useState("");
  const [errorMedida, setErrorMedida] = useState<string | null>(null);

  useEffect(() => {
    const espera = setTimeout(() => setConsulta(busca), 150);
    return () => clearTimeout(espera);
  }, [busca]);

  const cerrarTodo = () => {
    setBusca("");
    setModo("buscar");
    setTextoPalabras("");
    setModoMedida(false);
    setTextoMedida("");
    setErrorMedida(null);
    alCerrar();
  };

  const usarPalabras = () => {
    const texto = textoPalabras;
    if (!texto.trim()) return;
    cerrarTodo();
    alUsarPalabras(texto);
  };

  const etiquetaGrupo = (grupo: string) => {
    const clave = GRUPOS_NUEVOS[grupo] ?? `builder_grupo_${grupo}`;
    return t(clave);
  };

  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const textoBuscable = (r: ReglaCatalogo) => norm([
    r.titulo,
    r.grupo ?? "",
    etiquetaGrupo(r.grupo ?? "otros"),
    (r.clave ?? "").replace(/_/g, " "),
    r.frase ?? "",
    r.frase_parcial ?? "",
    r.ayuda ?? "",
    r.unidad ?? "",
    ...(r.parametros ?? []).flatMap((p) => [p.etiqueta ?? "", p.nombre ?? ""]),
    ...(r.empresas ?? []).flatMap((e) => [e.ticker ?? "", e.nombre ?? ""]),
  ].join(" "));

  const q = norm(consulta.trim());
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const ofrecidas = catalogo.reglas.filter((r) => r.ofrecida !== false);
  const base = ofrecidas.filter((r) => !reglas.some((e) => e.clave === r.clave));
  const puesto = (g: string) => (ORDEN_GRUPOS.indexOf(g) + 1 || 99);

  const puntuar = (r: ReglaCatalogo) => {
    const titulo = norm(r.titulo);
    const grupo = norm(etiquetaGrupo(r.grupo ?? "otros"));
    const clave = norm((r.clave ?? "").replace(/_/g, " "));
    let score = 0;
    if (tokens.some((tok) => titulo.startsWith(tok))) score += 3;
    if (tokens.some((tok) => titulo.includes(tok))) score += 2;
    if (tokens.some((tok) => grupo.includes(tok) || clave.includes(tok))) score += 1;
    return score;
  };

  const disponibles = q
    ? base
        .map((r) => {
          const texto = textoBuscable(r);
          const palabras = texto.split(/\s+/).filter(Boolean);
          return { r, texto, palabras };
        })
        .filter(({ texto, palabras }) => tokens.every((tok) => coincide(texto, palabras, tok)))
        .map(({ r }) => ({ r, score: puntuar(r) }))
        .sort((a, b) => b.score - a.score
          || puesto(a.r.grupo ?? "otros") - puesto(b.r.grupo ?? "otros")
          || a.r.titulo.localeCompare(b.r.titulo))
        .map(({ r }) => r)
    : base;
  const grupos = Array.from(new Set(disponibles.map((r) => r.grupo ?? "otros")));
  if (!q) grupos.sort((a, b) => puesto(a) - puesto(b));

  const poner = (r: ReglaCatalogo) => {
    const params = paramsPorDefecto(r);
    const nuevas = [...reglas, { clave: r.clave, params }];
    alCambiarReglas(nuevas, t("app_crear_regla_anadida"));
    setBusca("");
    alAnadir(r, nuevas.length - 1);
  };

  const enviar = () => {
    if (!textoMedida.trim() || enviarIntencion.isPending) return;
    setErrorMedida(null);
    enviarIntencion.mutate(textoMedida.trim(), {
      onSuccess: () => {
        cerrarTodo();
        aviso.mostrar({ texto: t("app_crear_medida_ok") });
      },
      onError: () => setErrorMedida(t("app_error_generico")),
    });
  };

  return (
    <Hoja
      visible={visible}
      titulo={t(modoMedida ? "app_crear_sugerir_medida" : "builder_anadir_titulo")}
      onCerrar={cerrarTodo}
    >
      {!modoMedida ? (
        <View style={styles.modos}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: modo === "buscar" }}
            onPress={() => setModo("buscar")}
            style={({ pressed }) => [styles.modo, { backgroundColor: modo === "buscar" ? color.pill : color.surface2 }, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.modoTexto, modo === "buscar" && styles.modoTextoActivo, { color: modo === "buscar" ? color.ink : color.muted }]}>
              {t("app_crear_modo_buscar")}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: modo === "palabras" }}
            onPress={() => setModo("palabras")}
            style={({ pressed }) => [styles.modo, { backgroundColor: modo === "palabras" ? color.pill : color.surface2 }, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.modoTexto, modo === "palabras" && styles.modoTextoActivo, { color: modo === "palabras" ? color.ink : color.muted }]}>
              {t("app_crear_modo_palabras")}
            </Text>
          </Pressable>
        </View>
      ) : null}
      {modoMedida ? (
        <View style={{ gap: 12 }}>
          <TextInput
            value={textoMedida}
            onChangeText={setTextoMedida}
            multiline
            maxLength={160}
            textAlignVertical="top"
            placeholder={t("app_crear_medida_placeholder")}
            placeholderTextColor={color.muted}
            accessibilityLabel={t("app_crear_sugerir_medida")}
            style={[styles.campoArea, { color: color.ink, backgroundColor: color.surface2 }]}
          />
          <Text style={[styles.mini, { color: color.muted }]}>{t("app_crear_medida_sin_datos")}</Text>
          {errorMedida ? <Mensaje texto={errorMedida} /> : null}
          <Boton
            pastilla
            texto={t("builder_intencion_enviar")}
            deshabilitado={enviarIntencion.isPending || !textoMedida.trim()}
            onPress={enviar}
          />
        </View>
      ) : modo === "palabras" ? (
        <CajaPalabras
          valor={textoPalabras}
          alCambiar={setTextoPalabras}
          placeholder={t("app_crear_anadir_placeholder")}
          textoBoton={t("app_crear_anadir")}
          alEnviar={usarPalabras}
          quedan={quedan}
          enEstrategia={enEstrategia}
          compacta
        />
      ) : (
        <View style={{ gap: 10 }}>
          <TextInput
            value={busca}
            onChangeText={setBusca}
            maxLength={120}
            autoCorrect={false}
            placeholder={t("app_crear_buscar_en_reglas", { count: ofrecidas.length })}
            placeholderTextColor={color.muted}
            accessibilityLabel={t("builder_reglas_busca")}
            style={[styles.buscar, { color: color.ink, backgroundColor: color.surface2 }]}
          />

          {grupos.map((grupo) => (
            <View key={grupo} style={{ marginTop: 10 }}>
              <Text accessibilityRole="header" style={[styles.grupoTitulo, { color: color.ink }]}>
                {etiquetaGrupo(grupo)}
              </Text>
              {disponibles
                .filter((r) => (r.grupo ?? "otros") === grupo)
                .map((r, idx) => {
                  const sola = mercado?.reglas?.[r.clave]?.sola;
                  return (
                    <Pressable
                      key={r.clave}
                      accessibilityRole="button"
                      onPress={() => poner(r)}
                      style={({ pressed }) => [
                        styles.fila,
                        idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <Text style={[styles.filaTitulo, { color: color.ink }]}>{r.titulo}</Text>
                      {sola !== undefined ? (
                        <Text style={[styles.filaValor, { color: color.muted }]}>{cifra(sola, idioma)}</Text>
                      ) : null}
                    </Pressable>
                  );
                })}
            </View>
          ))}

          {disponibles.length === 0 ? (
            <Text style={[styles.vacio, { color: color.ink2 }]}>{t("builder_no_matching_filters")}</Text>
          ) : null}

          <Pressable
            accessibilityRole="button"
            onPress={() => setModoMedida(true)}
            style={({ pressed }) => [styles.sugerir, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.sugerirTexto, { color: color.accent }]}>{t("app_crear_sugerir_medida")}</Text>
          </Pressable>
        </View>
      )}
    </Hoja>
  );
}

const styles = StyleSheet.create({
  modos: { flexDirection: "row", gap: 8 },
  modo: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  modoTexto: { fontSize: 15, fontWeight: "600" },
  modoTextoActivo: { fontWeight: "700" },
  buscar: { minHeight: 50, borderRadius: 14, paddingHorizontal: 14, fontSize: 17 },
  campoArea: { minHeight: 96, borderRadius: 14, padding: 14, fontSize: 17, lineHeight: 23 },
  mini: { fontSize: 13, lineHeight: 18 },
  grupoTitulo: { fontSize: 18, lineHeight: 24, fontWeight: "700", marginBottom: 4 },
  fila: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 50, gap: 12, paddingVertical: 8 },
  filaTitulo: { fontSize: 17, flex: 1 },
  filaValor: { fontSize: 16, fontVariant: ["tabular-nums"] },
  vacio: { fontSize: 17, lineHeight: 24, marginTop: 8 },
  sugerir: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start", marginTop: 8 },
  sugerirTexto: { fontSize: 15, fontWeight: "600" },
});
