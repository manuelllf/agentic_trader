// @vitest-environment jsdom
import { createElement, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: (props: ComponentProps<"a">) => createElement("a", props) }));
vi.mock("next-intl", async (importOriginal) => {
  const cuenta = (await import("@vennett/textos/messages/es/account.json")).default as Record<string, string>;
  const legal = (await import("@vennett/textos/messages/es/legal.json")).default as Record<string, string>;
  const editorial = (await import("@vennett/textos/messages/es/editorial.json")).default as Record<string, string>;
  const es = { ...legal, ...editorial, ...cuenta };
  return {
    ...(await importOriginal<object>()),
    useTranslations: () => (key: string) => es[key] ?? key,
    useLocale: () => "es",
  };
});
vi.mock("../_avisos/Campana", () => ({ Campana: () => null }));
import { LegalCuenta } from "./LegalCuenta";
import { desmontarCuenta, montarEnCuenta } from "./pruebas";

afterEach(desmontarCuenta);

describe("LegalCuenta", () => {
  it("lista los enlaces legales y editoriales con su destino igual que la app", () => {
    const { el } = montarEnCuenta(createElement(LegalCuenta));
    const enlaces = [...el.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(enlaces).toEqual([
      ["Aviso legal", "/legal/aviso"],
      ["Términos", "/legal/terminos"],
      ["Privacidad", "/legal/privacidad"],
      ["Quiénes somos", "/quienes-somos"],
      ["Política editorial", "/politica-editorial"],
      ["Cookies", "/legal/cookies"],
      ["Borrar cuenta", "/legal/borrar-cuenta"],
    ]);
    expect(el.querySelector("h1")?.textContent).toBe("Legal");
  });
});
