import { TRAZOS_MARCA } from "../../_ui/Marca";
import type { DatosTarjeta, PuntoTarjeta, TemaTarjeta } from "./tarjetaDatos";

type Paleta = {
  fondo: string;
  borde: string | null;
  tinta: string;
  marcaAcento: string;
  periodo: string;
  estrategia: string;
  cifraPos: string;
  cifraNeg: string;
  deltaPos: string;
  deltaNeg: string;
  deltaSub: string;
  base: string;
  spLinea: string;
  miLinea: string;
  leyenda: string;
  leyendaMia: string;
  divisor: string;
  statLabel: string;
  pie: string;
  dominio: string;
};

const PALETAS: Record<TemaTarjeta, Paleta> = {
  petrol: {
    fondo: "#052522",
    borde: null,
    tinta: "#FFFFFF",
    marcaAcento: "#8FE3D6",
    periodo: "rgba(255, 255, 255, 0.56)",
    estrategia: "rgba(255, 255, 255, 0.85)",
    cifraPos: "#8FE3D6",
    cifraNeg: "#FFFFFF",
    deltaPos: "#FFFFFF",
    deltaNeg: "rgba(255, 255, 255, 0.85)",
    deltaSub: "rgba(255, 255, 255, 0.56)",
    base: "rgba(255, 255, 255, 0.14)",
    spLinea: "rgba(255, 255, 255, 0.34)",
    miLinea: "#8FE3D6",
    leyenda: "rgba(255, 255, 255, 0.62)",
    leyendaMia: "#8FE3D6",
    divisor: "rgba(255, 255, 255, 0.12)",
    statLabel: "rgba(255, 255, 255, 0.52)",
    pie: "rgba(255, 255, 255, 0.56)",
    dominio: "rgba(255, 255, 255, 0.82)",
  },
  paper: {
    fondo: "#F5F6F4",
    borde: "#DFDFDA",
    tinta: "#000000",
    marcaAcento: "#0B6E68",
    periodo: "#6E6E73",
    estrategia: "#3C3C43",
    cifraPos: "#0B6E68",
    cifraNeg: "#000000",
    deltaPos: "#0B6E68",
    deltaNeg: "#000000",
    deltaSub: "#6E6E73",
    base: "#D8D8DC",
    spLinea: "#9A9AA0",
    miLinea: "#0B6E68",
    leyenda: "#6E6E73",
    leyendaMia: "#0B6E68",
    divisor: "#DFDFDA",
    statLabel: "#6E6E73",
    pie: "#6E6E73",
    dominio: "#000000",
  },
};

const SANS = '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export function coordenadasGrafica(puntos: PuntoTarjeta[], ancho: number, alto: number) {
  const padY = 10;
  let min = 0;
  let max = 0;
  for (const p of puntos) {
    if (p.estrategia < min) min = p.estrategia;
    if (p.estrategia > max) max = p.estrategia;
    if (p.sp500 < min) min = p.sp500;
    if (p.sp500 > max) max = p.sp500;
  }
  const rango = Math.max(max - min, 0.5);
  const yDe = (v: number) => padY + ((max - v) / rango) * (alto - padY * 2);
  const pasoX = puntos.length > 1 ? ancho / (puntos.length - 1) : ancho;

  const est = puntos.map((p, i) => ({ x: i * pasoX, y: yDe(p.estrategia) }));
  const sp = puntos.map((p, i) => ({ x: i * pasoX, y: yDe(p.sp500) }));
  return { est, sp, yCero: yDe(0) };
}

function truncarTexto(ctx: CanvasRenderingContext2D, texto: string, maxAncho: number): string {
  if (ctx.measureText(texto).width <= maxAncho) return texto;
  let s = texto;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxAncho) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

function rectRedondeado(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function nombreArchivoTarjeta(nombre: string): string {
  const limpio = nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `vennett-${limpio || "estrategia"}.png`;
}

/** Dibuja la tarjeta en un canvas 2x (760x880 px) fiel al mockup aprobado y devuelve el PNG. */
export async function renderizarTarjetaPng(datos: DatosTarjeta, tema: TemaTarjeta): Promise<Blob | null> {
  const p = PALETAS[tema];
  const W = 380;
  const conGrafica = datos.puntos.length >= 2;
  const H = conGrafica ? 452 : 316;
  const escala = 2;

  const canvas = document.createElement("canvas");
  canvas.width = W * escala;
  canvas.height = H * escala;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.scale(escala, escala);
  ctx.textBaseline = "alphabetic";

  // Fondo con esquinas redondeadas
  rectRedondeado(ctx, 0, 0, W, H, 14);
  ctx.fillStyle = p.fondo;
  ctx.fill();
  if (p.borde) {
    ctx.strokeStyle = p.borde;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const pad = 24;
  const anchoUtil = W - pad * 2;

  // 1. Cabecera: marca Vennett + periodo
  ctx.save();
  const marcaW = 82;
  const marcaEsc = marcaW / 999;
  ctx.translate(pad + 2 * marcaEsc, pad - 38 * marcaEsc);
  ctx.scale(marcaEsc, marcaEsc);
  ctx.fillStyle = p.tinta;
  ctx.fill(new Path2D(TRAZOS_MARCA[0]));
  ctx.fill(new Path2D(TRAZOS_MARCA[1]));
  ctx.fillStyle = p.marcaAcento;
  ctx.fill(new Path2D(TRAZOS_MARCA[2]));
  ctx.restore();

  ctx.font = `500 12px ${SANS}`;
  ctx.fillStyle = p.periodo;
  ctx.textAlign = "right";
  ctx.fillText(truncarTexto(ctx, datos.periodo, anchoUtil - 96), W - pad, pad + 13);

  // 2. Estrategia + cifra protagonista + delta
  let y = 84;
  ctx.textAlign = "left";
  ctx.font = `600 15px ${SANS}`;
  ctx.fillStyle = p.estrategia;
  ctx.fillText(truncarTexto(ctx, datos.nombre, anchoUtil), pad, y);

  y += 46;
  ctx.font = `700 44px ${SANS}`;
  ctx.fillStyle = datos.principal >= 0 ? p.cifraPos : p.cifraNeg;
  ctx.fillText(datos.principalTexto, pad, y);

  if (datos.diffTexto && datos.diffSub) {
    ctx.textAlign = "right";
    ctx.font = `700 16px ${SANS}`;
    ctx.fillStyle = (datos.diff ?? 0) >= 0 ? p.deltaPos : p.deltaNeg;
    ctx.fillText(datos.diffTexto, W - pad, y - 16);

    ctx.font = `400 12px ${SANS}`;
    ctx.fillStyle = p.deltaSub;
    ctx.fillText(datos.diffSub, W - pad, y);
  }

  // 3. Gráfica minimalista + leyenda
  if (conGrafica) {
    const grafY = 160;
    const grafH = 104;
    const { est, sp, yCero } = coordenadasGrafica(datos.puntos, anchoUtil, grafH);

    // Línea base 0 %
    ctx.save();
    ctx.strokeStyle = p.base;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(pad, grafY + yCero);
    ctx.lineTo(W - pad, grafY + yCero);
    ctx.stroke();
    ctx.restore();

    // S&P 500
    ctx.save();
    ctx.strokeStyle = p.spLinea;
    ctx.lineWidth = 1.75;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    sp.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pad + pt.x, grafY + pt.y) : ctx.lineTo(pad + pt.x, grafY + pt.y)));
    ctx.stroke();

    // Estrategia
    ctx.strokeStyle = p.miLinea;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    est.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pad + pt.x, grafY + pt.y) : ctx.lineTo(pad + pt.x, grafY + pt.y)));
    ctx.stroke();

    // Punto final
    const ult = est[est.length - 1];
    ctx.fillStyle = p.miLinea;
    ctx.beginPath();
    ctx.arc(pad + ult.x, grafY + ult.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Leyenda
    const leyY = grafY + grafH + 18;
    ctx.textAlign = "left";
    ctx.font = `600 12px ${SANS}`;
    ctx.fillStyle = p.leyendaMia;
    ctx.fillText(`${datos.etiquetaCartera} ${datos.principalTexto}`, pad, leyY);

    if (datos.spTexto) {
      ctx.textAlign = "right";
      ctx.font = `400 12px ${SANS}`;
      ctx.fillStyle = p.leyenda;
      ctx.fillText(`S&P 500 ${datos.spTexto}`, W - pad, leyY);
    }
  }

  // 4. Datos clave en 3 columnas limpias
  const statsY = H - 122;
  ctx.strokeStyle = p.divisor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, statsY);
  ctx.lineTo(W - pad, statsY);
  ctx.stroke();

  const colW = anchoUtil / 3;
  datos.stats.forEach((st, i) => {
    const cx = pad + i * colW;
    ctx.textAlign = "left";
    ctx.font = `400 11px ${SANS}`;
    ctx.fillStyle = p.statLabel;
    ctx.fillText(truncarTexto(ctx, st.etiqueta, colW - 8), cx, statsY + 25);

    ctx.font = `600 15px ${SANS}`;
    ctx.fillStyle = p.tinta;
    ctx.fillText(truncarTexto(ctx, st.valor, colW - 8), cx, statsY + 46);
  });

  // 5. Pie: tickers + dominio
  const pieY = H - 52;
  ctx.strokeStyle = p.divisor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, pieY);
  ctx.lineTo(W - pad, pieY);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.font = `400 11px ${MONO}`;
  ctx.fillStyle = p.pie;
  ctx.fillText(truncarTexto(ctx, datos.tickers, anchoUtil - 92), pad, pieY + 28);

  ctx.textAlign = "right";
  ctx.font = `600 12px ${SANS}`;
  ctx.fillStyle = p.dominio;
  ctx.fillText(datos.dominio, W - pad, pieY + 28);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}
