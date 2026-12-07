import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Hoja } from "@/compartido/ui/Hoja";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { useEnviarIntencion } from "../consultas/crear";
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

type Props = {
  visible: boolean;
  catalogo: Catalogo;
  mercado: Mercado | null;
  reglas: ReglaElegida[];
  alCerrar: () => void;
  alAnadir: (regla: ReglaCatalogo, indiceNuevo: number) => void;
  alCambiarReglas: (reglas: ReglaElegida[], texto?: string) => void;
};

/** Hoja «Añadir regla» con buscador, grupos del catálogo ampliado y «Sugerir una medida» (maqueta HOJ.anadir). */
export function HojaAnadir({ visible, catalogo, mercado, reglas, alCerrar, alAnadir, alCambiarReglas }: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const aviso = useToast();
  const enviarIntencion = useEnviarIntencion();

  const [busca, setBusca] = useState("");
  const [consulta, setConsulta] = useState("");
  const [modoMedida, setModoMedida] = useState(false);
  const [textoMedida, setTextoMedida] = useState("");
  const [errorMedida, setErrorMedida] = useState<string | null>(null);

  useEffect(() => {
    const espera = setTimeout(() => setConsulta(busca), 150);
    return () => clearTimeout(espera);
  }, [busca]);

  const cerrarTodo = () => {
    setBusca("");
    setModoMedida(false);
    setTextoMedida("");
    setErrorMedida(null);
    alCerrar();
  };

  const etiquetaGrupo = (grupo: string) => {
    const clave = GRUPOS_NUEVOS[grupo] ?? `builder_grupo_${grupo}`;
    return t(clave);
  };

  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const q = norm(consulta.trim());
  const ofrecidas = catalogo.reglas.filter((r) => r.ofrecida !== false);
  const disponibles = ofrecidas.filter(
    (r) =>
      !reglas.some((e) => e.clave === r.clave) &&
      norm(`${r.titulo} ${r.grupo ?? ""} ${etiquetaGrupo(r.grupo ?? "otros")}`).includes(q),
  );
  const puesto = (g: string) => (ORDEN_GRUPOS.indexOf(g) + 1 || 99);
  const grupos = Array.from(new Set(disponibles.map((r) => r.grupo ?? "otros"))).sort((a, b) => puesto(a) - puesto(b));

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
