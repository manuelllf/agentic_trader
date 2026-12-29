import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { enLista, type IdiomaFrase } from "@/compartido/estrategia/frase";
import { TextoEstrategia } from "@/compartido/estrategia/TextoEstrategia";
import { useTema } from "@/compartido/tema/useTema";
import { EditorEscudo } from "@/compartido/ui/EditorEscudo";
import { Escudo } from "@/compartido/ui/Escudo";
import { Hoja } from "@/compartido/ui/Hoja";
import { Segmento } from "@/compartido/ui/Segmento";
import type { Estado } from "../modelo/estado";
import { cifra, type Idioma } from "../modelo/receta";
import type { Catalogo, PreviewSeleccion } from "../modelo/tipos";

type Props = {
  estado: Estado;
  catalogo: Catalogo;
  previa: PreviewSeleccion | null;
  nombres: Record<string, string>;
  errorNombre: boolean;
  alCambiar: (cambios: Partial<Estado>) => void;
  alLimpiarErrorNombre: () => void;
};

/** Pantalla final «Nombre y visibilidad»: escudo editable, nombre, manifiesto, embudo y visibilidad. */
export function FaseFirmar({
  estado,
  catalogo,
  previa,
  nombres,
  errorNombre,
  alCambiar,
  alLimpiarErrorNombre,
}: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const idiomaFrase: IdiomaFrase = idioma;
  const { color } = useTema();
  const [focoNombre, setFocoNombre] = useState(false);
  const [editandoEscudo, setEditandoEscudo] = useState(false);

  const elegidas = previa?.elegidas ?? [];
  const total = previa?.evaluadas ?? null;
  const cumplen = previa?.cumplen_reglas ?? null;
  const listaNombres = enLista(
    elegidas.map((e) => e.corto ?? e.nombre ?? e.ticker),
    idiomaFrase,
  );

  return (
    <View style={styles.cuerpo}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("app_crear_editar_escudo")}
        onPress={() => setEditandoEscudo(true)}
        style={({ pressed }) => [styles.escudoBtn, pressed && { opacity: 0.75 }]}
      >
        <Escudo nombre={estado.nombre || "?"} valor={estado.escudo} tamano={116} />
        <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("app_crear_editar_escudo")}</Text>
      </Pressable>

      <View style={styles.nombreCaja}>
        <TextInput
          value={estado.nombre}
          onChangeText={(nombre) => {
            alCambiar({ nombre });
            if (nombre.trim()) alLimpiarErrorNombre();
          }}
          onFocus={() => setFocoNombre(true)}
          onBlur={() => setFocoNombre(false)}
          maxLength={28}
          autoCorrect={false}
          placeholder={t("app_crear_ponle_nombre")}
          placeholderTextColor={color.muted}
          accessibilityLabel={t("builder_revisar_nombre")}
          style={[
            styles.nombreInput,
            {
              color: color.ink,
              borderBottomColor: errorNombre ? color.bad : focoNombre ? color.accent : color.line2,
            },
          ]}
        />
        {errorNombre ? (
          <Text accessibilityRole="alert" style={[styles.errorCentro, { color: color.bad }]}>
            {t("app_crear_falta_nombre")}
          </Text>
        ) : null}
      </View>

      <View style={{ marginTop: 22 }}>
        <TextoEstrategia
          reglas={estado.reglas}
          catalogo={catalogo.reglas}
          sectores={catalogo.sectores}
          nombres={nombres}
          pesos={estado.pesos}
          nEmpresas={estado.n_empresas}
          reparto={estado.reparto}
          maxPorSector={estado.max_por_sector}
          cadaDia1={estado.cadaDia1}
          tamano="normal"
        />
      </View>

      {total !== null && cumplen !== null && total > 0 ? (
        <Text style={[styles.embudo, { color: color.ink2 }]}>
          {elegidas.length > 0
            ? t.rich("app_crear_embudo_frase", {
                b: (x) => <Text style={{ color: color.ink, fontWeight: "700" }}>{x}</Text>,
                total: cifra(total, idioma),
                cumplen: cifra(cumplen, idioma),
                entran: elegidas.length,
                lista: listaNombres,
              })
            : t.rich("app_crear_embudo_sin_lista", {
                b: (x) => <Text style={{ color: color.ink, fontWeight: "700" }}>{x}</Text>,
                total: cifra(total, idioma),
                cumplen: cifra(cumplen, idioma),
                entran: 0,
              })}
        </Text>
      ) : null}

      <View style={styles.seccion}>
        <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
          {t("app_crear_quien_la_ve")}
        </Text>
        {(["privada", "publicada"] as const).map((v, idx) => {
          const activa = estado.visibilidad === v;
          return (
            <Pressable
              key={v}
              accessibilityRole="radio"
              accessibilityState={{ checked: activa }}
              onPress={() => alCambiar({ visibilidad: v, ...(v === "privada" ? { declara: null } : {}) })}
              style={[
                styles.filaRadio,
                idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
              ]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.radioTitulo, { color: color.ink }]}>
                  {t(v === "privada" ? "app_crear_solo_resultado" : "app_crear_publicada")}
                </Text>
                <Text style={[styles.radioDesc, { color: color.muted }]}>
                  {t(v === "privada" ? "app_crear_solo_resultado_d" : "app_crear_publicada_d")}
                </Text>
              </View>
              <View
                style={[
                  styles.radio,
                  activa
                    ? { borderColor: color.accent, borderWidth: 7 }
                    : { borderColor: color.line2, borderWidth: 2 },
                ]}
              />
            </Pressable>
          );
        })}

        {estado.visibilidad === "publicada" ? (
          <View style={{ gap: 8, marginTop: 12 }}>
            <Text style={[styles.declTitulo, { color: color.ink }]}>{t("app_crear_tienes_acciones")}</Text>
            <Segmento
              opciones={[
                { valor: "si", texto: t("builder_yes") },
                { valor: "no", texto: t("builder_no") },
              ] as const}
              valor={estado.declara}
              alElegir={(declara) => alCambiar({ declara })}
            />
            {!estado.declara ? (
              <Text accessibilityRole="alert" style={[styles.error, { color: color.bad }]}>
                {t("app_crear_contesta_publicar")}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      <Text style={[styles.mini, { color: color.muted }]}>{t("app_crear_sin_historico")}</Text>

      <Hoja visible={editandoEscudo} titulo={t("app_crear_editar_escudo")} onCerrar={() => setEditandoEscudo(false)}>
        <EditorEscudo nombre={estado.nombre} valor={estado.escudo} alCambiar={(escudo) => alCambiar({ escudo })} tamano={104} />
      </Hoja>
    </View>
  );
}

const styles = StyleSheet.create({
  cuerpo: { gap: 4 },
  escudoBtn: { alignItems: "center", gap: 8, marginTop: 6, marginBottom: 12 },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
  nombreCaja: { gap: 6 },
  nombreInput: { textAlign: "center", fontSize: 30, lineHeight: 40, fontWeight: "700", letterSpacing: -0.6, borderBottomWidth: 2, paddingTop: 4, paddingBottom: 8 },
  errorCentro: { fontSize: 15, textAlign: "center" },
  error: { fontSize: 15 },
  embudo: { fontSize: 17, lineHeight: 25, fontWeight: "500", marginTop: 16 },
  seccion: { marginTop: 26 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2, marginBottom: 6 },
  filaRadio: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 10 },
  radioTitulo: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  radioDesc: { fontSize: 15, lineHeight: 20 },
  radio: { width: 24, height: 24, borderRadius: 12 },
  declTitulo: { fontSize: 16, fontWeight: "600" },
  mini: { fontSize: 13, lineHeight: 18, marginTop: 18 },
});
