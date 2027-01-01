"use client";

// Sección principal de la portada orientada a la idea: hero a la izquierda y panel de resultado a la derecha.

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "@/components/Enlace";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import TurnstileWidget from "@/components/TurnstileWidget";
import { guardarRecetaPortada } from "@/lib/liga/ideaPortada";
import { probarIdeaPublica, type ReglaIdeaPublica } from "@/lib/liga/ideaPublica";
import { estilosDePortada, type CincoDemo, type PortadaDemo } from "@/lib/liga/portada";
import { ESTILOS, valorRegla, type Estilo } from "../estrategias/estilos";
import { hrefCrear, hrefCrearConEstilo, hrefPublico } from "../_ui/enlacesPublicos";
import { Globo, decodificarMapa } from "./globo/motor";
import { decimal, diaMes, miles, type Idioma } from "./formato";

const OPCIONES_N = [3, 5, 7, 10] as const;
type TamanoCartera = (typeof OPCIONES_N)[number];

const ESPERA_TOKEN_MS = 12_000;
const PESOS_IDEA_PROPIA = { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 };
const REPARTO_IDEA_PROPIA = "igual";
const MAX_POR_SECTOR_IDEA_PROPIA = 2;
export const CLAVE_RESULTADO_PORTADA = "vennett.portada-resultado";
const VIGENCIA_RESULTADO_MS = 24 * 60 * 60 * 1000;
const MAX_FRASE = 300;
const N_VALIDOS = new Set<number>(OPCIONES_N);

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

type Aviso = null | "vacio" | "nada" | "sin_cupo" | "error" | "casilla";

type PanelEstilo = { tipo: "estilo"; clave: string };
type PanelPropia = {
  tipo: "propia";
  frase: string;
  reglas: ReglaIdeaPublica[];
  sinAplicar: string[];
  total: number;
  pasan: number;
  elegidas: CincoDemo[];
  mapa: string;
};
type EstadoPanel = PanelEstilo | PanelPropia;

type ResultadoGuardado = (PanelEstilo | PanelPropia) & { nEmpresas: TamanoCartera };

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function esTamanoValido(v: unknown): v is TamanoCartera {
  return typeof v === "number" && N_VALIDOS.has(v);
}

function esElegidaValida(v: unknown): v is CincoDemo {
  return esObjeto(v)
    && typeof v.ticker === "string" && v.ticker.length > 0 && v.ticker.length <= 20
    && typeof v.nombre === "string" && v.nombre.length <= 200
    && typeof v.rango === "number" && Number.isInteger(v.rango) && v.rango >= 0
    && typeof v.nota === "number" && Number.isFinite(v.nota);
}

function esReglaIdeaValida(v: unknown): v is ReglaIdeaPublica {
  return esObjeto(v)
    && typeof v.clave === "string" && /^[a-z0-9_]{1,64}$/.test(v.clave)
    && typeof v.titulo === "string" && v.titulo.length <= 200
    && typeof v.detalle === "string" && v.detalle.length <= 300
    && (v.fragmento === undefined || v.fragmento === null || (typeof v.fragmento === "string" && v.fragmento.length <= MAX_FRASE))
    && (v.params === undefined || esObjeto(v.params));
}

function guardarResultadoPortada(dato: ResultadoGuardado): void {
  try {
    window.sessionStorage.setItem(CLAVE_RESULTADO_PORTADA, JSON.stringify({
      guardadaEn: Date.now(),
      resultado: dato,
    }));
  } catch { /* sin almacenamiento, la vuelta empieza en el primer estilo */ }
}

function limpiarResultadoPortada(): void {
  try { window.sessionStorage.removeItem(CLAVE_RESULTADO_PORTADA); } catch { /* noop */ }
}

function leerResultadoPortada(estilosDisponibles: readonly string[]): ResultadoGuardado | null {
  try {
    const crudo = window.sessionStorage.getItem(CLAVE_RESULTADO_PORTADA);
    if (!crudo) return null;
    const parsed: unknown = JSON.parse(crudo);
    if (!esObjeto(parsed)) { limpiarResultadoPortada(); return null; }
    const { guardadaEn, resultado } = parsed;
    if (typeof guardadaEn !== "number" || !Number.isFinite(guardadaEn)
      || Date.now() - guardadaEn > VIGENCIA_RESULTADO_MS
      || guardadaEn > Date.now() + 60_000) {
      limpiarResultadoPortada();
      return null;
    }
    if (!esObjeto(resultado) || !esTamanoValido(resultado.nEmpresas)) {
      limpiarResultadoPortada();
      return null;
    }
    if (resultado.tipo === "estilo") {
      if (typeof resultado.clave !== "string" || !estilosDisponibles.includes(resultado.clave)) {
        limpiarResultadoPortada();
        return null;
      }
      return { tipo: "estilo", clave: resultado.clave, nEmpresas: resultado.nEmpresas };
    }
    if (resultado.tipo === "propia") {
      if (typeof resultado.frase !== "string" || resultado.frase.trim().length < 3 || resultado.frase.length > MAX_FRASE
        || !Array.isArray(resultado.reglas) || resultado.reglas.length === 0 || resultado.reglas.length > 50
        || !resultado.reglas.every(esReglaIdeaValida)
        || !Array.isArray(resultado.sinAplicar) || !resultado.sinAplicar.every((s) => typeof s === "string" && s.length <= 200)
        || typeof resultado.total !== "number" || !Number.isInteger(resultado.total) || resultado.total <= 0
        || typeof resultado.pasan !== "number" || !Number.isInteger(resultado.pasan) || resultado.pasan < 0
        || !Array.isArray(resultado.elegidas) || resultado.elegidas.length > 20
        || !resultado.elegidas.every(esElegidaValida)
        || typeof resultado.mapa !== "string") {
        limpiarResultadoPortada();
        return null;
      }
      return {
        tipo: "propia",
        frase: resultado.frase,
        reglas: resultado.reglas,
        sinAplicar: resultado.sinAplicar,
        total: resultado.total,
        pasan: resultado.pasan,
        elegidas: resultado.elegidas,
        mapa: resultado.mapa,
        nEmpresas: resultado.nEmpresas,
      };
    }
    limpiarResultadoPortada();
    return null;
  } catch {
    limpiarResultadoPortada();
    return null;
  }
}

type Segmento = { texto: string; marca: boolean };

function segmentarFrase(frase: string, reglas: ReglaIdeaPublica[]): Segmento[] {
  const baja = frase.toLowerCase();
  const rangos: { inicio: number; fin: number }[] = [];
  for (const r of reglas) {
    const frag = r.fragmento?.trim();
    if (!frag) continue;
    const idx = baja.indexOf(frag.toLowerCase());
    if (idx < 0) continue;
    rangos.push({ inicio: idx, fin: idx + frag.length });
  }
  if (rangos.length === 0) return [{ texto: frase, marca: false }];
  rangos.sort((a, b) => a.inicio - b.inicio || b.fin - a.fin);
  const limpios: { inicio: number; fin: number }[] = [];
  for (const r of rangos) {
    const prev = limpios[limpios.length - 1];
    if (!prev || r.inicio >= prev.fin) limpios.push(r);
  }
  const partes: Segmento[] = [];
  let cursor = 0;
  for (const r of limpios) {
    if (r.inicio > cursor) partes.push({ texto: frase.slice(cursor, r.inicio), marca: false });
    partes.push({ texto: frase.slice(r.inicio, r.fin), marca: true });
    cursor = r.fin;
  }
  if (cursor < frase.length) partes.push({ texto: frase.slice(cursor), marca: false });
  return partes;
}

function esEstiloCompleto(estilo: Estilo | undefined): estilo is Estilo {
  return Boolean(
    estilo
    && Array.isArray(estilo.reglas)
    && estilo.reglas.length > 0
    && estilo.pesos
    && Object.keys(estilo.pesos).length > 0
    && typeof estilo.reparto === "string"
    && estilo.reparto.length > 0
    && typeof estilo.max_por_sector === "number",
  );
}

function valorDeTamano(
  params: Record<string, unknown>,
  t: (clave: string, valores?: Record<string, string | number>) => string,
  idioma: Idioma,
): string {
  const desde = Number(params.desde);
  const hasta = Number(params.hasta);
  if (!Number.isFinite(desde) || !Number.isFinite(hasta)) return "";
  if (hasta >= 5_000_000) {
    return t("builder_regla_minimo", {
      valor: idioma === "en" ? `$${miles(desde, idioma)}M` : `${miles(desde, idioma)}\u00a0M$`,
    });
  }
  return t("builder_regla_rango", { desde: miles(desde, idioma), hasta: miles(hasta, idioma) });
}

function valorDeReglaIdea(
  regla: ReglaIdeaPublica,
  t: (clave: string, valores?: Record<string, string | number>) => string,
  idioma: Idioma,
): string {
  if (regla.clave === "solo_sectores" && regla.detalle) return regla.detalle;
  const params = (regla.params ?? {}) as Record<string, number | string[]>;
  if (regla.clave === "tamano") {
    const tam = valorDeTamano(params, t, idioma);
    if (tam) return tam;
  }
  const val = valorRegla({ clave: regla.clave, params }, t, idioma);
  if (val && !val.includes("NaN") && !val.includes("undefined")) return val;
  return regla.detalle;
}

function CheckIcono() {
  return (
    <span className="icono" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </span>
  );
}

/** El tamaño pedido, o el mayor de los permitidos que llenan las empresas disponibles. */
function tamanoPosible(pedido: TamanoCartera, disponibles: number): TamanoCartera {
  if (pedido <= disponibles) return pedido;
  return [...OPCIONES_N].reverse().find((n) => n <= disponibles) ?? OPCIONES_N[0];
}

type Props = { datos: PortadaDemo | null; idioma: Idioma };

export function Demo({ datos, idioma }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const idIdea = useId();
  const idMsg = useId();
  const idPriv = useId();
  const sitekey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";

  const orden = useMemo(() => estilosDePortada(datos), [datos]);
  const [idea, setIdea] = useState("");
  const [k, setK] = useState(0);
  const [nEmpresas, setNEmpresas] = useState<TamanoCartera>(5);
  const [ultimoPanel, setUltimoPanel] = useState<EstadoPanel>(() => ({
    tipo: "estilo",
    clave: orden[0] ?? "calidad",
  }));
  const [leyendo, setLeyendo] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [foco, setFoco] = useState(-1);
  const [turnstileActivo, setTurnstileActivo] = useState(false);
  const [resetKey, setResetKey] = useState(0);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const resCabRef = useRef<HTMLDivElement>(null);
  const botonesRef = useRef<(HTMLButtonElement | null)[]>([]);
  const lienzoRef = useRef<HTMLCanvasElement>(null);
  const cajaRef = useRef<HTMLDivElement>(null);
  const globoRef = useRef<Globo | null>(null);
  const globoTotalRef = useRef<number>(0);
  const ultimaClaveGloboRef = useRef<string>("");

  const tokenRef = useRef("");
  const casillaRef = useRef(false);
  const pendienteRef = useRef<{ frase: string } | null>(null);
  const esperaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const enVueloRef = useRef(false);
  const ultimaFraseRef = useRef("");
  const restauradoRef = useRef(false);

  // Al volver del alta o con el botón atrás, restaura el último resultado antes del primer pintado sin pedir nada a la API.
  useIsomorphicLayoutEffect(() => {
    if (restauradoRef.current) return;
    restauradoRef.current = true;
    const guardado = leerResultadoPortada(orden);
    if (!guardado) return;
    setNEmpresas(guardado.nEmpresas);
    if (guardado.tipo === "estilo") {
      const idx = (orden as readonly string[]).indexOf(guardado.clave);
      if (idx >= 0) setK(idx);
      setUltimoPanel({ tipo: "estilo", clave: guardado.clave });
    } else {
      setIdea(guardado.frase);
      ultimaFraseRef.current = guardado.frase;
      setUltimoPanel({
        tipo: "propia",
        frase: guardado.frase,
        reglas: guardado.reglas,
        sinAplicar: guardado.sinAplicar,
        total: guardado.total,
        pasan: guardado.pasan,
        elegidas: guardado.elegidas,
        mapa: guardado.mapa,
      });
    }
  }, [orden]);

  const claveEstiloPanel = ultimoPanel.tipo === "estilo" ? ultimoPanel.clave : (orden[k] ?? "calidad");
  const estiloDemo = datos?.estilos[claveEstiloPanel];
  const estiloCatalogo = ESTILOS.find((e) => e.clave === claveEstiloPanel) ?? ESTILOS[0];

  const vista = useMemo(() => {
    if (ultimoPanel.tipo === "propia") {
      const esPocas = ultimoPanel.pasan < 3 || ultimoPanel.elegidas.length < 3;
      const nEfectivo = tamanoPosible(nEmpresas, ultimoPanel.elegidas.length);
      return {
        tipo: "propia" as const,
        esPocas,
        total: ultimoPanel.total,
        pasan: ultimoPanel.pasan,
        mapa: ultimoPanel.mapa,
        mapaClave: `propia:${ultimoPanel.frase}:${ultimoPanel.pasan}`,
        frase: ultimoPanel.frase,
        partes: segmentarFrase(ultimoPanel.frase, ultimoPanel.reglas),
        reglas: ultimoPanel.reglas.map((r) => ({
          clave: r.clave,
          titulo: r.titulo,
          valor: valorDeReglaIdea(r, t, idioma),
          params: r.params ?? {},
        })),
        sinAplicar: ultimoPanel.sinAplicar,
        elegidas: ultimoPanel.elegidas,
        nEfectivo,
      };
    }
    const elegidas = estiloDemo ? (estiloDemo.elegidas ?? estiloDemo.cinco) : [];
    const nEfectivo = datos ? tamanoPosible(nEmpresas, elegidas.length) : nEmpresas;
    const total = datos?.total ?? null;
    const pasan = estiloDemo?.pasan ?? null;
    return {
      tipo: "estilo" as const,
      esPocas: false,
      total,
      pasan,
      mapa: estiloDemo?.mapa ?? "",
      mapaClave: `estilo:${claveEstiloPanel}`,
      frase: "",
      partes: null,
      reglas: estiloCatalogo.reglas.map((r) => ({
        clave: r.clave,
        titulo: t(`estr_regla_titulo_${r.clave}`),
        valor: r.clave === "tamano" ? (valorDeTamano(r.params, t, idioma) || valorRegla(r, t, idioma)) : valorRegla(r, t, idioma),
        params: r.params as Record<string, unknown>,
      })),
      sinAplicar: [] as string[],
      elegidas,
      nEfectivo,
    };
  }, [ultimoPanel, estiloDemo, estiloCatalogo, datos, nEmpresas, claveEstiloPanel, t, idioma]);

  const elegidasVisibles = useMemo(
    () => vista.elegidas.slice(0, vista.nEfectivo),
    [vista.elegidas, vista.nEfectivo],
  );

  const bits = useMemo(() => {
    if (!vista.total || !vista.mapa) return null;
    return decodificarMapa(vista.mapa, vista.total);
  }, [vista.total, vista.mapa]);

  const totalGlobo = vista.total && vista.mapa ? vista.total : 0;

  useEffect(() => {
    if (!totalGlobo || !lienzoRef.current || !cajaRef.current) return;
    if (globoRef.current && globoTotalRef.current === totalGlobo) return;
    globoRef.current?.destruir();
    const anillos = datos && datos.total === totalGlobo
      ? datos.anillos.map((a) => ({ rango: a.rango, etiqueta: t("portada_anillo", { musd: miles(a.musd, idioma) }) }))
      : [];
    const g = new Globo(lienzoRef.current, cajaRef.current, {
      total: totalGlobo,
      anillos,
      alContar: () => {},
      alTocar: (s) => {
        if (s.tipo === "cinco") setFoco(s.indice);
      },
    });
    globoRef.current = g;
    globoTotalRef.current = totalGlobo;
    ultimaClaveGloboRef.current = "";
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el globo solo se recrea si cambia el total o el idioma
  }, [totalGlobo, idioma]);

  useEffect(() => {
    return () => {
      globoRef.current?.destruir();
      globoRef.current = null;
      abortRef.current?.abort();
      if (esperaTimerRef.current) clearTimeout(esperaTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!globoRef.current || !bits || vista.esPocas || vista.pasan === null) return;
    const instant = ultimaClaveGloboRef.current === vista.mapaClave;
    ultimaClaveGloboRef.current = vista.mapaClave;
    globoRef.current.encender(
      bits,
      elegidasVisibles.map((c) => ({ ticker: c.ticker, rango: c.rango })),
      vista.pasan,
      instant,
      -1,
    );
  }, [bits, elegidasVisibles, vista.pasan, vista.esPocas, vista.mapaClave, totalGlobo]);

  const limpiarEsperaToken = useCallback(() => {
    if (esperaTimerRef.current) {
      clearTimeout(esperaTimerRef.current);
      esperaTimerRef.current = null;
    }
    pendienteRef.current = null;
  }, []);

  const scrollAlResultadoMovil = useCallback(() => {
    if (typeof window === "undefined" || window.innerWidth >= 960) return;
    const target = resCabRef.current;
    if (!target || typeof target.scrollIntoView !== "function") return;
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }, []);

  const enviarPeticion = useCallback(async (frase: string, turnstileToken: string) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    enVueloRef.current = true;
    setLeyendo(true);
    setAviso(null);

    const res = await probarIdeaPublica({ frase, turnstile: turnstileToken }, idioma, ctrl.signal);
    if (res.estado === "cancelada" || abortRef.current !== ctrl) return;

    abortRef.current = null;
    enVueloRef.current = false;
    setLeyendo(false);
    if (sitekey) {
      tokenRef.current = "";
      setResetKey((v) => v + 1);
    }

    if (res.estado === "ok") {
      if (res.datos.reglas.length === 0) {
        setAviso("nada");
        return;
      }
      limpiarResultadoPortada();
      setUltimoPanel({
        tipo: "propia",
        frase: res.datos.frase,
        reglas: res.datos.reglas,
        sinAplicar: res.datos.sin_aplicar,
        total: res.datos.total,
        pasan: res.datos.pasan,
        elegidas: res.datos.elegidas,
        mapa: res.datos.mapa,
      });
      setFoco(-1);
      setAviso(null);
      scrollAlResultadoMovil();
      return;
    }
    if (res.estado === "sin_cupo") {
      setAviso("sin_cupo");
      return;
    }
    setAviso("error");
  }, [idioma, sitekey, scrollAlResultadoMovil]);

  // Con la casilla a la vista no hay límite de tiempo: la idea queda en espera y sale al marcarla.
  const esperarCasilla = useCallback(() => {
    casillaRef.current = true;
    if (!pendienteRef.current) return;
    if (esperaTimerRef.current) clearTimeout(esperaTimerRef.current);
    esperaTimerRef.current = null;
    enVueloRef.current = false;
    setLeyendo(false);
    setAviso("casilla");
  }, []);

  const alRecibirToken = useCallback((tok: string) => {
    tokenRef.current = tok;
    casillaRef.current = false;
    if (!tok || !pendienteRef.current) return;
    const { frase } = pendienteRef.current;
    limpiarEsperaToken();
    void enviarPeticion(frase, tok);
  }, [enviarPeticion, limpiarEsperaToken]);

  const solicitarIdea = useCallback((raw: string) => {
    if (enVueloRef.current) return;
    const frase = raw.replace(/\s+/g, " ").trim();
    if (frase.length < 3) {
      setAviso("vacio");
      inputRef.current?.focus();
      return;
    }
    ultimaFraseRef.current = frase;
    setTurnstileActivo(true);
    if (sitekey && !tokenRef.current && casillaRef.current) {
      pendienteRef.current = { frase };
      esperarCasilla();
      return;
    }
    if (sitekey && !tokenRef.current) {
      enVueloRef.current = true;
      setLeyendo(true);
      setAviso(null);
      pendienteRef.current = { frase };
      if (esperaTimerRef.current) clearTimeout(esperaTimerRef.current);
      esperaTimerRef.current = setTimeout(() => {
        if (!pendienteRef.current) return;
        limpiarEsperaToken();
        enVueloRef.current = false;
        setLeyendo(false);
        setAviso("error");
        setResetKey((v) => v + 1);
      }, ESPERA_TOKEN_MS);
      return;
    }
    void enviarPeticion(frase, tokenRef.current || "");
  }, [sitekey, enviarPeticion, limpiarEsperaToken, esperarCasilla]);

  const onSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    solicitarIdea(idea);
  };

  const onKeyDownTextarea = (ev: KeyboardEvent<HTMLTextAreaElement>) => {
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      solicitarIdea(idea);
    }
  };

  const elegirEstilo = (indice: number, conScroll: boolean) => {
    const clave = orden[indice];
    if (!clave) return;
    // El servidor ya pudo gastar el token de la petición que se corta: el siguiente intento pide otro.
    if (abortRef.current && sitekey) {
      tokenRef.current = "";
      setResetKey((v) => v + 1);
    }
    abortRef.current?.abort();
    abortRef.current = null;
    limpiarEsperaToken();
    enVueloRef.current = false;
    setLeyendo(false);
    limpiarResultadoPortada();
    setAviso(null);
    setK(indice);
    setUltimoPanel({ tipo: "estilo", clave });
    setFoco(-1);
    if (conScroll) scrollAlResultadoMovil();
  };

  const moverEstilo = (indice: number, tecla: string) => {
    const paso = tecla === "ArrowDown" || tecla === "ArrowRight" ? 1 : tecla === "ArrowUp" || tecla === "ArrowLeft" ? -1 : 0;
    if (!paso) return false;
    const siguiente = (indice + paso + orden.length) % orden.length;
    elegirEstilo(siguiente, false);
    botonesRef.current[siguiente]?.focus();
    return true;
  };

  const enfocarIdea = () => {
    const inp = inputRef.current;
    if (!inp) return;
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    inp.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth", block: "center" });
    setTimeout(() => inp.focus(), 120);
  };

  const guardarActual = () => {
    if (ultimoPanel.tipo === "propia") {
      guardarResultadoPortada({ ...ultimoPanel, nEmpresas: vista.nEfectivo });
      guardarRecetaPortada({
        idea: vista.frase,
        reglas: vista.reglas.map((r) => ({ clave: r.clave, params: { ...r.params } })),
        pesos: { ...PESOS_IDEA_PROPIA },
        n_empresas: vista.nEfectivo,
        reparto: REPARTO_IDEA_PROPIA,
        max_por_sector: MAX_POR_SECTOR_IDEA_PROPIA,
        resumen: { reglas: vista.reglas.length, empresas: vista.nEfectivo },
      });
      return;
    }
    guardarResultadoPortada({ tipo: "estilo", clave: claveEstiloPanel, nEmpresas: vista.nEfectivo });
    if (esEstiloCompleto(estiloCatalogo)) {
      guardarRecetaPortada({
        idea: "",
        estilo: claveEstiloPanel,
        reglas: estiloCatalogo.reglas.map((r) => ({ clave: r.clave, params: { ...r.params } })),
        pesos: { ...estiloCatalogo.pesos },
        n_empresas: vista.nEfectivo,
        reparto: estiloCatalogo.reparto,
        max_por_sector: estiloCatalogo.max_por_sector,
        resumen: { reglas: estiloCatalogo.reglas.length, empresas: vista.nEfectivo },
      });
    }
  };

  const senalarEmpresa = (indice: number) => {
    setFoco(indice);
    globoRef.current?.senalar(indice, -1);
  };

  const hrefGuardar = vista.tipo === "propia"
    ? hrefCrear(idioma)
    : hrefCrearConEstilo(claveEstiloPanel, idioma);

  const anchoBarra = vista.total && vista.pasan !== null && vista.pasan > 0
    ? `${Math.max((vista.pasan / Math.max(vista.total, 1)) * 100, 1.5).toFixed(1)}%`
    : "0%";

  const hayGlobo = Boolean(totalGlobo > 0 && vista.mapa);
  const mostrarCorte = !vista.esPocas && (elegidasVisibles.length > 0 || hayGlobo);
  const tituloResultado = vista.total !== null && vista.pasan !== null
    ? vista.esPocas
      ? t("portada_res_pocas", { total: miles(vista.total, idioma), pasan: miles(vista.pasan, idioma) })
      : t("portada_res_titulo", {
        total: miles(vista.total, idioma),
        pasan: miles(vista.pasan, idioma),
        n: vista.nEfectivo,
      })
    : t("portada_criba_nota_sin_datos");

  const ariaGlobo = vista.total !== null && vista.pasan !== null
    ? vista.tipo === "estilo"
      ? t("portada_globo_estado", {
        pasan: miles(vista.pasan, idioma),
        total: miles(vista.total, idioma),
        estilo: t(`builder_style_${claveEstiloPanel}_titulo`),
        nombres: elegidasVisibles.map((c) => c.nombre).join(", "),
      })
      : t("portada_res_globo_estado", {
        pasan: miles(vista.pasan, idioma),
        total: miles(vista.total, idioma),
        nombres: elegidasVisibles.map((c) => c.nombre).join(", "),
      })
    : "";

  return (
    <section className="pi-top" id="tu-idea" aria-labelledby="pi-h1">
      <div className="contenedor pi-grid">
        <div className="pi-hero">
          <h1 id="pi-h1" className="pi-titulo">{t("portada_promesa")}<span className="punto">.</span></h1>
          <p className="pi-bajada">
            {datos
              ? t("portada_idea_bajada", { total: miles(datos.total, idioma) })
              : t("portada_idea_bajada_sin_datos")}
          </p>

          <form className="pi-form" onSubmit={onSubmit} noValidate>
            <label className="sr-only" htmlFor={idIdea}>{t("portada_idea_label")}</label>
            <textarea
              ref={inputRef}
              id={idIdea}
              className="pi-input"
              rows={2}
              maxLength={300}
              value={idea}
              placeholder={t("portada_idea_placeholder")}
              aria-describedby={aviso ? `${idPriv} ${idMsg}` : idPriv}
              onFocus={() => setTurnstileActivo(true)}
              onChange={(ev) => {
                setTurnstileActivo(true);
                setIdea(ev.target.value);
                if (aviso === "vacio" && ev.target.value.trim().length >= 3) setAviso(null);
              }}
              onKeyDown={onKeyDownTextarea}
            />
            <button type="submit" className="btn pri" disabled={leyendo} aria-busy={leyendo}>
              {leyendo ? t("portada_idea_leyendo") : t("portada_idea_boton")}
            </button>
            <p className="pi-privacidad" id={idPriv}>
              {t.rich("portada_idea_privacidad", {
                enlace: (chunks) => (
                  <Link prefetch={false} href={hrefPublico("/legal/privacidad", idioma)}>{chunks}</Link>
                ),
              })}
            </p>
            <div className="pi-turnstile">
              <TurnstileWidget
                onToken={alRecibirToken}
                resetKey={resetKey}
                action="idea_portada"
                enabled={turnstileActivo}
                onInteractive={esperarCasilla}
              />
            </div>
            <p
              id={idMsg}
              className={aviso === "error" || aviso === "vacio" ? "pi-form-msg es-error" : "pi-form-msg"}
              role="status"
              aria-live="polite"
              hidden={!aviso}
            >
              {aviso === "vacio" && t("portada_idea_msg_vacio")}
              {aviso === "casilla" && t("portada_idea_msg_casilla")}
              {aviso === "nada" && t("portada_idea_msg_nada")}
              {aviso === "sin_cupo" && (
                <>
                  {t("portada_idea_msg_sin_cupo")}
                  <Link prefetch={false} className="pi-form-msg-accion" href={hrefCrear(idioma)}>
                    {t("portada_idea_msg_crear_cuenta")}
                  </Link>
                </>
              )}
              {aviso === "error" && (
                <>
                  {t("portada_idea_msg_error")}
                  <button
                    type="button"
                    className="pi-form-msg-accion"
                    onClick={() => solicitarIdea(ultimaFraseRef.current || idea)}
                  >
                    {t("portada_idea_msg_reintentar")}
                  </button>
                </>
              )}
            </p>
          </form>

          <p className="pi-estilos-pista" id="estilos-pista">{t("portada_estilos_pista")}</p>
          <div className="pi-estilos" role="radiogroup" aria-labelledby="estilos-pista">
            {orden.map((clave, j) => {
              const checked = ultimoPanel.tipo === "estilo" && clave === ultimoPanel.clave;
              return (
                <button
                  key={clave}
                  ref={(b) => { botonesRef.current[j] = b; }}
                  type="button"
                  className="pi-estilo"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={j === k ? 0 : -1}
                  onClick={() => elegirEstilo(j, true)}
                  onKeyDown={(ev) => {
                    if (moverEstilo(j, ev.key)) ev.preventDefault();
                  }}
                >
                  {t(`builder_style_${clave}_titulo`)}
                </button>
              );
            })}
          </div>

          <div className="pi-hero-pie">
            <ul className="pi-garantias" aria-label={t("portada_garantias_aria")}>
              <li><CheckIcono />{t("portada_garantia_banco")}</li>
              <li><CheckIcono />{t("portada_garantia_tarjeta")}</li>
              <li><CheckIcono />{t("portada_garantia_dinero")}</li>
            </ul>
            <Link prefetch={false} className="pi-link-discreto" href={hrefPublico("/estrategias", idioma)}>
              {t("portada_cta_estrategias")}
            </Link>
          </div>
        </div>

        <div
          className="pi-resultado"
          aria-live="polite"
          aria-busy={leyendo}
          data-leyendo={leyendo ? "true" : "false"}
        >
          <div className="pi-res-contenido">
            <div className="pi-res-cab" ref={resCabRef}>
              <h2 className="pi-res-titulo">{tituloResultado}</h2>
              {vista.total !== null && vista.pasan !== null && vista.pasan > 0 && (
                <div className="pi-barra" aria-hidden="true"><i style={{ width: anchoBarra }} /></div>
              )}
            </div>
            {vista.partes && (
              <p className="pi-dicho">
                {vista.partes.map((p, i) => (
                  p.marca ? <mark key={i}>{p.texto}</mark> : <span key={i}>{p.texto}</span>
                ))}
              </p>
            )}
            <ul className="pi-reglas">
              {vista.reglas.map((r, i) => (
                <li key={`${r.clave}-${i}`} className="pi-regla">
                  <span className="pi-regla-titulo">{r.titulo}</span>
                  <span className="pi-regla-val">{r.valor}</span>
                </li>
              ))}
            </ul>
            {vista.sinAplicar.length > 0 && (
              <p className="pi-sin-aplicar">
                {t("portada_res_sin_aplicar", { items: vista.sinAplicar.join(", ") })}
              </p>
            )}
          </div>

          <div className={vista.esPocas ? "pi-corte-grid es-pocas" : "pi-corte-grid"}>
            {mostrarCorte && (
              <div className="pi-corte-izq">
                <div className="criba-n" role="group" aria-label={t("portada_criba_n_label")}>
                  <span>{t("portada_res_cartera")}</span>
                  {OPCIONES_N.map((opcion) => {
                    const deshabilitada = vista.elegidas.length > 0 && opcion > vista.elegidas.length;
                    const pressed = !deshabilitada && vista.nEfectivo === opcion;
                    return (
                      <button
                        key={opcion}
                        type="button"
                        aria-label={deshabilitada
                          ? t("portada_res_opcion_n_no", { n: opcion, disponibles: vista.elegidas.length })
                          : t("portada_res_opcion_n", { n: opcion })}
                        aria-pressed={pressed}
                        aria-disabled={deshabilitada || undefined}
                        onClick={() => {
                          if (!deshabilitada) {
                            setNEmpresas(opcion);
                            setFoco(-1);
                          }
                        }}
                      >
                        {opcion}
                      </button>
                    );
                  })}
                </div>
                {elegidasVisibles.length > 0 && (
                  <ol className="pi-elegidas">
                    {elegidasVisibles.map((c, idx) => (
                      <li
                        key={c.ticker}
                        className="pi-elegida"
                        tabIndex={0}
                        data-foco={idx === foco ? "true" : "false"}
                        onMouseEnter={() => senalarEmpresa(idx)}
                        onFocus={() => senalarEmpresa(idx)}
                        onClick={() => senalarEmpresa(idx)}
                        onKeyDown={(ev) => {
                          if (ev.key === "Enter" || ev.key === " ") {
                            ev.preventDefault();
                            senalarEmpresa(idx);
                          }
                        }}
                      >
                        <span className="pi-elegida-info">
                          <span className="pi-ticker">{c.ticker}</span>
                          <span className="pi-nombre-emp">{c.nombre}</span>
                        </span>
                        <span className="pi-nota-emp">
                          {t("portada_criba_nota", { nota: decimal(c.nota, idioma) })}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            <div className="pi-res-acciones">
              {vista.esPocas ? (
                <button type="button" className="btn pri" onClick={enfocarIdea}>
                  {t("portada_res_cambiar")}
                </button>
              ) : (
                <>
                  <Link
                    prefetch={false}
                    className="btn pri"
                    href={hrefGuardar}
                    onClick={(ev) => {
                      ev.preventDefault();
                      guardarActual();
                      router.push(hrefGuardar);
                    }}
                  >
                    {t("portada_res_guardar")}
                  </Link>
                  <button type="button" className="btn" onClick={enfocarIdea}>
                    {t("portada_res_cambiar")}
                  </button>
                </>
              )}
            </div>

            {hayGlobo && (
              <div
                className="pi-globo-wrap"
                hidden={vista.esPocas}
                aria-label={t("portada_globo_aria", { total: miles(totalGlobo, idioma) })}
              >
                <div className="pi-globo-lienzo" ref={cajaRef}>
                  <canvas ref={lienzoRef} role="img" aria-label={ariaGlobo} />
                </div>
                <p className="pi-globo-ayuda">{t("portada_globo_ayuda")}</p>
              </div>
            )}

            {datos?.notas_del && (
              <p className="pi-res-pie">
                {t("portada_res_foto", { fecha: diaMes(datos.notas_del, idioma) })}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
