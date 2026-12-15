export type TipoBotIA = "entrenamiento" | "busqueda" | "agente" | "otro";

export interface BotIA {
  readonly nombre: string;
  readonly tipo: TipoBotIA;
}

// Fuente unica de rastreadores de IA compartida con robots.ts y proxy.ts.
export const BOTS_IA: readonly BotIA[] = [
  { nombre: "GPTBot", tipo: "entrenamiento" },
  { nombre: "OAI-SearchBot", tipo: "busqueda" },
  { nombre: "ChatGPT-User", tipo: "agente" },
  { nombre: "ClaudeBot", tipo: "entrenamiento" },
  { nombre: "Claude-SearchBot", tipo: "busqueda" },
  { nombre: "Claude-User", tipo: "agente" },
  { nombre: "PerplexityBot", tipo: "busqueda" },
  { nombre: "Perplexity-User", tipo: "agente" },
  { nombre: "Google-Extended", tipo: "entrenamiento" },
  { nombre: "Google-CloudVertexBot", tipo: "agente" },
  { nombre: "Applebot-Extended", tipo: "entrenamiento" },
  { nombre: "CCBot", tipo: "entrenamiento" },
  { nombre: "Bytespider", tipo: "entrenamiento" },
  { nombre: "Amazonbot", tipo: "otro" },
  { nombre: "meta-externalagent", tipo: "entrenamiento" },
  { nombre: "meta-externalfetcher", tipo: "agente" },
  { nombre: "meta-webindexer", tipo: "busqueda" },
  { nombre: "Bingbot", tipo: "busqueda" },
  { nombre: "DuckAssistBot", tipo: "agente" },
  { nombre: "MistralAI-User", tipo: "agente" },
  { nombre: "cohere-ai", tipo: "agente" },
  { nombre: "YouBot", tipo: "busqueda" },
  { nombre: "AI2Bot", tipo: "entrenamiento" },
  { nombre: "GrokBot", tipo: "busqueda" },
  { nombre: "DeepSeekBot", tipo: "entrenamiento" },
  { nombre: "Timpibot", tipo: "busqueda" },
] as const;

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const PATRONES_BOTS_IA = BOTS_IA.map((bot) => ({
  bot,
  patron: new RegExp(`(?:^|[^a-z0-9-])${escaparRegex(bot.nombre)}(?:$|[^a-z0-9-])`, "i"),
}));

/** Clasifica un User-Agent como bot de IA conocido o null si no coincide con ninguno. */
export function clasificarBotIA(userAgent: string | null | undefined): BotIA | null {
  if (!userAgent) return null;
  for (const { bot, patron } of PATRONES_BOTS_IA) {
    if (patron.test(userAgent)) return bot;
  }
  return null;
}
