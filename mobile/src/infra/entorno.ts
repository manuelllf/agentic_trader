import Constants from "expo-constants";

function exigir(valor: string | undefined, nombre: string): string {
  if (!valor) throw new Error(`Falta ${nombre}: cópialo de mobile/.env.example a mobile/.env.`);
  return valor;
}

// Las variables EXPO_PUBLIC_* se sustituyen al compilar, por eso se nombran enteras.
export const entorno = {
  apiUrl: exigir(process.env.EXPO_PUBLIC_API_URL, "EXPO_PUBLIC_API_URL"),
  supabaseUrl: exigir(process.env.EXPO_PUBLIC_SUPABASE_URL, "EXPO_PUBLIC_SUPABASE_URL"),
  supabaseClave: exigir(process.env.EXPO_PUBLIC_SUPABASE_KEY, "EXPO_PUBLIC_SUPABASE_KEY"),
  versionApp: Constants.expoConfig?.version ?? "0.0.0",
};
