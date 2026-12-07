import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import WebView from "react-native-webview";

/** Clave pública de Cloudflare Turnstile (la misma que la web). Vacía = sin comprobación en la app. */
export const TURNSTILE_CLAVE = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
export const TURNSTILE_ACTIVO = TURNSTILE_CLAVE.length > 0;

// Origen de la web: Turnstile acepta el token porque la página de la prueba parece estar en vennett.app.
const ORIGEN = "https://vennett.app";

function paginaDe(clave: string): string {
  const clavaJson = JSON.stringify(clave);
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}</style></head>
<body><div id="w"></div>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=alCargar&render=explicit" async defer></script>
<script>
function enviar(t){ window.ReactNativeWebView.postMessage(t || ""); }
function alCargar(){
  turnstile.render("#w", { sitekey: ${clavaJson}, size: "flexible", appearance: "interaction-only",
    callback: enviar, "expired-callback": function(){ enviar(""); }, "error-callback": function(){ enviar(""); } });
}
</script></body></html>`;
}

/**
 * Comprobación anti-bots de la web, dentro de la app. Cada token vale una sola vez:
 * al gastarlo, el padre sube `reinicio` y el widget se monta de nuevo.
 */
export function Turnstile({ alCambiar, reinicio }: { alCambiar: (token: string) => void; reinicio: number }) {
  const html = useMemo(() => paginaDe(TURNSTILE_CLAVE), []);
  if (!TURNSTILE_ACTIVO) return null;
  return (
    <View style={styles.marco}>
      <WebView
        key={reinicio}
        originWhitelist={["*"]}
        source={{ html, baseUrl: ORIGEN }}
        onMessage={(evento) => alCambiar(evento.nativeEvent.data)}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        style={styles.web}
        containerStyle={styles.web}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  marco: { height: 70, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  web: { backgroundColor: "transparent", width: "100%", height: 70 },
});
