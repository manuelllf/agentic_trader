"use client";

import { TRAZOS_MARCA } from "../../_ui/Marca";

export type FilaTarjetaPng = readonly [etiqueta: string, valor: string, destacado: boolean];

export interface DatosTarjetaPng {
  nombre: string;
  titulo: string;
  etiqueta: string;
  cifra: string;
  filas: readonly FilaTarjetaPng[];
  pie: string;
  pieMarca: string;
}

const VIEWBOX_MARCA = [-2, 38, 999, 210] as const;
const FUENTE_TARJETA = "'Figtree', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export function dibujarTarjetaPng(datos: DatosTarjetaPng): HTMLCanvasElement {
  const W = 1200;
  const H = 675;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  g.fillStyle = "#052826";
  g.fillRect(0, 0, W, H);

  if (typeof Path2D !== "undefined") {
    const alto = 40;
    const k = alto / VIEWBOX_MARCA[3];
    g.save();
    g.translate(64, 56);
    g.scale(k, k);
    g.translate(-VIEWBOX_MARCA[0], -VIEWBOX_MARCA[1]);
    TRAZOS_MARCA.forEach((d, n) => {
      g.fillStyle = n === 2 ? "#5CC98A" : "#FFFFFF";
      g.fill(new Path2D(d));
    });
    g.restore();
  }

  g.textBaseline = "alphabetic";
  g.fillStyle = "#8FB9B4";
  g.font = `600 26px ${FUENTE_TARJETA}`;
  g.textAlign = "right";
  g.fillText(datos.titulo, W - 64, 82);

  g.textAlign = "left";
  g.fillStyle = "#8FB9B4";
  g.font = `600 28px ${FUENTE_TARJETA}`;
  g.fillText(datos.etiqueta, 64, 190);

  let tam = 108;
  g.font = `700 ${tam}px ${FUENTE_TARJETA}`;
  while (tam > 44 && g.measureText(datos.cifra).width > W - 128) {
    tam -= 4;
    g.font = `700 ${tam}px ${FUENTE_TARJETA}`;
  }
  g.fillStyle = "#FFFFFF";
  g.fillText(datos.cifra, 64, 190 + 14 + tam * 0.9);

  let y = 348;
  for (const [etiq, val, destacado] of datos.filas) {
    g.fillStyle = "#16403D";
    g.fillRect(64, y, W - 128, 2);
    g.fillStyle = "#B5C7C5";
    g.font = `500 30px ${FUENTE_TARJETA}`;
    g.textAlign = "left";
    g.fillText(etiq, 64, y + 52);
    g.fillStyle = destacado ? "#5CC98A" : "#FFFFFF";
    g.font = `700 32px ${FUENTE_TARJETA}`;
    g.textAlign = "right";
    g.fillText(val, W - 64, y + 52);
    y += 68;
  }

  g.textAlign = "left";
  g.fillStyle = "#8FB9B4";
  g.font = `500 22px ${FUENTE_TARJETA}`;
  const palabras = datos.pie.split(" ");
  const lineas: string[] = [];
  let actual = "";
  for (const p of palabras) {
    const prueba = actual ? `${actual} ${p}` : p;
    if (g.measureText(prueba).width > W - 128 && actual) {
      lineas.push(actual);
      actual = p;
    } else {
      actual = prueba;
    }
  }
  if (actual) lineas.push(actual);
  lineas.slice(0, 2).forEach((l, n, arr) => {
    g.fillText(l, 64, H - 30 - 30 * (arr.length - n));
  });
  g.fillText(datos.pieMarca, 64, H - 28);

  return canvas;
}

export function exportarTarjetaPng(datos: DatosTarjetaPng): void {
  const hecho = () => {
    const canvas = dibujarTarjetaPng(datos);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const archivo = new File([blob], `vennett-${datos.nombre}.png`, { type: "image/png" });
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [archivo] }) &&
        /Android|iPhone|iPad/i.test(navigator.userAgent)
      ) {
        navigator.share({ files: [archivo], title: datos.titulo }).catch(() => {});
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = archivo.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, "image/png");
  };

  const cargaFuente =
    typeof document !== "undefined" && document.fonts?.load
      ? document.fonts.load("700 40px Figtree").catch(() => {})
      : Promise.resolve();
  void cargaFuente.then(hecho);
}
