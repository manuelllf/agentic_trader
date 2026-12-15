import { describe, expect, it } from "vitest";
import { BOTS_IA, clasificarBotIA } from "./botsIA";

describe("clasificarBotIA", () => {
  it.each(BOTS_IA.map((bot) => [bot.nombre, bot.tipo] as const))(
    "reconoce %s como tipo %s en un User-Agent realista",
    (nombre, tipo) => {
      const ua = `Mozilla/5.0 (compatible; ${nombre}/1.0; +https://example.com/bot)`;
      expect(clasificarBotIA(ua)).toEqual({ nombre, tipo });
    },
  );

  it.each(BOTS_IA.map((bot) => [bot.nombre, bot.tipo] as const))(
    "reconoce %s sin distinguir mayúsculas ni minúsculas",
    (nombre, tipo) => {
      expect(clasificarBotIA(nombre.toLowerCase())).toEqual({ nombre, tipo });
      expect(clasificarBotIA(nombre.toUpperCase())).toEqual({ nombre, tipo });
    },
  );

  it("no tiene nombres duplicados", () => {
    const nombres = BOTS_IA.map((bot) => bot.nombre.toLowerCase());
    expect(new Set(nombres).size).toBe(nombres.length);
  });

  it.each([
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "curl/8.7.1",
    "mi-ccbot-falso/1.0",
    "",
    null,
    undefined,
  ])("devuelve null para navegador normal o cadena vacía (%s)", (ua) => {
    expect(clasificarBotIA(ua)).toBeNull();
  });
});
