import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Stack } from "expo-router";
import { useTema } from "@/compartido/tema/useTema";
import type { AccionCabecera } from "@/compartido/ui/accionCabecera";
import { BotonCabecera } from "@/compartido/ui/BotonCabecera";
import { MenuFlotante } from "@/compartido/ui/MenuFlotante";

type ColoresBarra = { ink: string; accent: string; muted: string };

/** Convierte acciones declarativas en botones y menús nativos de `Stack.Toolbar` para iOS. */
export function elementosBarraIos(acciones: readonly AccionCabecera[], color: ColoresBarra) {
  return acciones.map((a) => {
    if (a.menu && a.menu.length > 0) {
      return (
        <Stack.Toolbar.Menu
          key={a.clave}
          icon={a.sf}
          accessibilityLabel={a.etiqueta}
          disabled={a.deshabilitado}
          tintColor={color.ink}
        >
          {a.menu.map((m) => (
            <Stack.Toolbar.MenuAction
              key={m.texto}
              icon={m.sf}
              destructive={m.destructiva}
              onPress={m.onPress}
            >
              {m.texto}
            </Stack.Toolbar.MenuAction>
          ))}
        </Stack.Toolbar.Menu>
      );
    }
    if (a.texto) {
      return (
        <Stack.Toolbar.Button
          key={a.clave}
          onPress={a.onPress}
          disabled={a.deshabilitado}
          tintColor={color.accent}
          accessibilityLabel={a.etiqueta}
        >
          {a.etiqueta}
        </Stack.Toolbar.Button>
      );
    }
    return (
      <Stack.Toolbar.Button
        key={a.clave}
        onPress={a.onPress}
        disabled={a.deshabilitado}
        tintColor={color.ink}
        accessibilityLabel={a.etiqueta}
      >
        <Stack.Toolbar.Icon sf={a.sf} />
        <Stack.Toolbar.Label>{a.etiqueta}</Stack.Toolbar.Label>
        {a.aviso ? (
          <Stack.Toolbar.Badge style={{ backgroundColor: color.accent, color: color.accent, fontSize: 8 }}>
            {"•"}
          </Stack.Toolbar.Badge>
        ) : null}
      </Stack.Toolbar.Button>
    );
  });
}

/** Dibuja `AccionCabecera[]` en la barra de Android (botones tonales M3 y menú flotante). */
export function AccionesAndroid({ acciones }: { acciones: readonly AccionCabecera[] }) {
  const { color } = useTema();
  return (
    <>
      {acciones.map((a) => {
        if (a.menu && a.menu.length > 0) {
          return <BotonMenuAndroid key={a.clave} accion={a} />;
        }
        if (a.texto) {
          return (
            <Pressable
              key={a.clave}
              accessibilityRole="button"
              accessibilityLabel={a.etiqueta}
              accessibilityState={{ disabled: Boolean(a.deshabilitado) }}
              disabled={a.deshabilitado}
              onPress={a.onPress}
              hitSlop={8}
              style={[styles.textoBtn, { backgroundColor: color.surface2 }]}
            >
              <Text numberOfLines={1} style={[styles.texto, { color: a.deshabilitado ? color.muted : color.accent }]}>
                {a.etiqueta}
              </Text>
            </Pressable>
          );
        }
        return (
          <BotonCabecera
            key={a.clave}
            etiqueta={a.etiqueta}
            alPulsar={a.onPress ?? (() => {})}
            deshabilitado={a.deshabilitado}
          >
            {a.icono(color.ink)}
            {a.aviso ? <View style={[styles.punto, { backgroundColor: color.accent }]} /> : null}
          </BotonCabecera>
        );
      })}
    </>
  );
}

function BotonMenuAndroid({ accion }: { accion: AccionCabecera }) {
  const { color } = useTema();
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <BotonCabecera
        etiqueta={accion.etiqueta}
        alPulsar={() => setAbierto(true)}
        deshabilitado={accion.deshabilitado}
      >
        {accion.icono(color.ink)}
      </BotonCabecera>
      <MenuFlotante visible={abierto} acciones={accion.menu ?? []} onCerrar={() => setAbierto(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  punto: { position: "absolute", top: 10, right: 10, width: 8, height: 8, borderRadius: 4 },
  textoBtn: { height: 40, borderRadius: 20, justifyContent: "center", paddingHorizontal: 15 },
  texto: { fontSize: 15, fontWeight: "600" },
});
