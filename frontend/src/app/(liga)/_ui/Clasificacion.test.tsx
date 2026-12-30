import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Clasificacion, HuecoClasificacion } from "./Clasificacion";
import { FilaEquipo } from "./FilaEquipo";
import mensajes from "@vennett/textos/messages/es/league.json";

vi.mock("next-intl", () => ({
  useLocale: () => "es",
  useTranslations: () => (key: string, values?: { numero?: number; total?: number }) =>
    (key.startsWith("liga_") ? mensajes[key as keyof typeof mensajes] ?? key : key)
      .replace("{numero}", String(values?.numero ?? ""))
      .replace("{total}", String(values?.total ?? "")),
}));

it("conserva filas y huecos y oculta la cabecera en m?vil", () => {
  const salida = renderToStaticMarkup(<Clasificacion><HuecoClasificacion>105</HuecoClasificacion></Clasificacion>);
  expect(salida).toContain('ranking-cabecera" hidden="" aria-hidden="true"');
  expect(salida).toContain('class="gap">105');
  expect(salida).toContain("league_orden_rentabilidad");
  expect(salida).not.toContain("common_ranking_puntos_balance");
});

it("ya no muestra la nota de la jornada provisional", () => {
  const salida = renderToStaticMarkup(
    <Clasificacion>
      <FilaEquipo puesto={1} nombre="Equipo"
        escudo={{ forma: "circulo", dibujo: "liso", color1: "#123456", color2: null, iniciales: null }}
        etiqueta="Alias" vsIndice={0} acumulado={null} />
    </Clasificacion>,
  );
  expect(salida).toContain("Equipo");
  expect(salida).not.toContain("sigue en curso: los puestos son provisionales");
});
