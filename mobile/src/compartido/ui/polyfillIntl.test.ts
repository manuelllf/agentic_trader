import { createRequire } from "node:module";
import { createElement, type ReactElement } from "react";
import { IntlProvider, useTranslations } from "use-intl";
import { afterEach, describe, expect, it } from "vitest";
import { asegurarIntlPluralRules } from "./polyfillIntl";

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require("react-dom/server") as {
  renderToStaticMarkup: (element: ReactElement) => string;
};

const MENSAJES = {
  es: {
    reglas: "{count, plural, one {# regla} other {# reglas}}",
  },
  en: {
    reglas: "{count, plural, one {# rule} other {# rules}}",
  },
} as const;

function Etiqueta({ count }: { count: number }) {
  const t = useTranslations();
  return createElement("span", null, t("reglas", { count }));
}

function renderizar(locale: "es" | "en", count: number) {
  const props = {
    locale,
    messages: MENSAJES[locale],
    timeZone: "UTC",
  } as unknown as Parameters<typeof IntlProvider>[0];
  return renderToStaticMarkup(createElement(IntlProvider, props, createElement(Etiqueta, { count })));
}

describe("polyfillIntl", () => {
  const descriptorOriginal = Object.getOwnPropertyDescriptor(Intl, "PluralRules");

  afterEach(() => {
    if (descriptorOriginal) {
      Object.defineProperty(Intl, "PluralRules", descriptorOriginal);
    }
  });

  it("no pisa Intl.PluralRules nativo si ya existe y funciona", () => {
    const nativo = Intl.PluralRules;
    asegurarIntlPluralRules();
    expect(Intl.PluralRules).toBe(nativo);
  });

  it("instala el polyfill cuando falta Intl.PluralRules (Hermes) y resuelve plurales en es y en", () => {
    Object.defineProperty(Intl, "PluralRules", {
      value: undefined,
      writable: true,
      configurable: true,
    });
    expect(Intl.PluralRules).toBeUndefined();

    asegurarIntlPluralRules();

    expect(typeof Intl.PluralRules).toBe("function");
    expect(renderizar("es", 1)).toBe("<span>1 regla</span>");
    expect(renderizar("es", 3)).toBe("<span>3 reglas</span>");
    expect(renderizar("en", 1)).toBe("<span>1 rule</span>");
    expect(renderizar("en", 3)).toBe("<span>3 rules</span>");
  });
});
