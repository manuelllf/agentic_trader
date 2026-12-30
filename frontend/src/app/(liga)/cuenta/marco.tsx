"use client";

// Piezas comunes de Tu cuenta, alineadas con la app nativa. Cada pantalla pinta su barra y su cuerpo.

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { asistentesMcpHabilitado } from "./asistentes/habilitado";
import { IconoVennett } from "./asistentes/proveedores";
import { exportarMisDatos } from "@/lib/liga/cuenta";
import { Hoja } from "../_ui/Hoja";
import { CabeceraApp } from "../_ui/CabeceraApp";

export type Pantalla =
  | "inicio"
  | "nombre"
  | "clave"
  | "verificacion"
  | "avisos"
  | "asistentes"
  | "legal"
  | "borrar"
  | "plan";

export const RUTAS: Record<Pantalla, string> = {
  inicio: "/cuenta",
  nombre: "/cuenta/nombre",
  clave: "/cuenta/clave",
  verificacion: "/cuenta/verificacion",
  avisos: "/cuenta/avisos",
  asistentes: "/cuenta/asistentes",
  legal: "/cuenta/legal",
  borrar: "/cuenta/borrar",
  plan: "/cuenta/plan",
};

export const TITULOS = {
  inicio: "app_cuenta_titulo",
  nombre: "app_cuenta_nombre_titulo",
  clave: "account_clave",
  verificacion: "account_titulo_verificacion",
  avisos: "account_avisos",
  asistentes: "app_cuenta_asistentes_titulo",
  legal: "account_legal",
  borrar: "account_titulo_borrar",
  plan: "account_grupo_plan",
} as const satisfies Record<Pantalla, string>;

export interface NavCuenta {
  modo: "hoja" | "pagina";
  /** Fuera del panel: la barra lleva «‹ Cuenta». */
  hondo: boolean;
  /** Sección abierta a la derecha en escritorio; el menú lateral la marca. */
  actual?: Pantalla;
  /** En escritorio dividido, el panel lateral lleva el h1 y el detalle un h2 sin campana. */
  enLateral?: boolean;
  dividida?: boolean;
  /** Clase de la pantalla que entra en la hoja (empuje de iOS). */
  animacion: "" | "cu-entra" | "cu-vuelve";
  ir: (p: Pantalla) => void;
  volver: () => void;
  /** Cierra la hoja; en la página no hace nada. */
  cerrar: () => void;
  avisar: (texto: string) => void;
  marcarCambios: (hay: boolean) => void;
}

const ContextoNav = createContext<NavCuenta | null>(null);
export const ProveedorNavCuenta = ContextoNav.Provider;

export function useNavCuenta(): NavCuenta {
  const nav = useContext(ContextoNav);
  if (!nav) throw new Error("useNavCuenta fuera de Cuenta");
  return nav;
}

/** Con algo escrito sin guardar, cerrar la hoja pregunta antes. */
export function useCambiosSinGuardar(hay: boolean): void {
  const { marcarCambios } = useNavCuenta();
  useEffect(() => {
    marcarCambios(hay);
    return () => marcarCambios(false);
  }, [hay, marcarCambios]);
}

const CHEVRON_ATRAS = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M15 5l-7 7 7 7" />
  </svg>
);

/** Barra de la pantalla: en subpágina, atrás redondo y título a la izquierda; en escritorio, título del panel. */
export function BarraCuenta({
  titulo,
  accion,
  derecha,
  onVolver,
  etiquetaVolver,
}: {
  titulo: string;
  accion?: ReactNode;
  derecha?: ReactNode;
  onVolver?: () => void;
  etiquetaVolver?: string;
}) {
  const t = useTranslations();
  const nav = useNavCuenta();
  const destino = t("account_volver");
  if (nav.modo === "hoja") {
    const atras = nav.hondo ? (
      <button
        type="button"
        className="cu-atras"
        aria-label={etiquetaVolver ?? t("account_volver_aria", { destino })}
        onClick={onVolver ?? nav.volver}
      >
        {CHEVRON_ATRAS}
        <span>{destino}</span>
      </button>
    ) : null;
    return (
      <div className="hoja-liga-nav">
        <span className="lado">{atras}</span>
        <h2 id="cu-hoja-titulo">{titulo}</h2>
        <span className="lado der">
          {accion ??
            (nav.hondo ? null : (
              <button type="button" className="hoja-liga-acc der" onClick={nav.cerrar}>
                {t("account_listo")}
              </button>
            ))}
        </span>
      </div>
    );
  }
  if (nav.dividida && !nav.enLateral) {
    return (
      <header className="cu-panel-cab">
        <h1 className="cu-panel-titulo">{titulo}</h1>
        {accion && <span className="cu-panel-accion">{accion}</span>}
      </header>
    );
  }
  if (!nav.hondo) {
    return <CabeceraApp grande titulo={titulo} derecha={derecha ?? accion} />;
  }
  return (
    <CabeceraApp
      sinCampana
      titulo={titulo}
      volver={{
        etiqueta: etiquetaVolver ?? t("account_volver_aria", { destino }),
        onClick: onVolver ?? nav.volver,
        className: "cu-volver",
      }}
      derecha={derecha ?? accion}
    />
  );
}

/** Acción de la barra (Guardar, Cambiar): petróleo semibold; gris mientras no hay nada que hacer. */
export function AccionBarra({
  texto,
  desactivada = false,
  onClick,
}: {
  texto: string;
  desactivada?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="cu-accion" disabled={desactivada} onClick={onClick}>
      {texto}
    </button>
  );
}

export function CuerpoCuenta({ children, llega = false }: { children: ReactNode; llega?: boolean }) {
  const nav = useNavCuenta();
  const cuerpo = (
    <div className={`cu${nav.animacion ? ` ${nav.animacion}` : ""}${llega ? " cu-llega" : ""}`}>{children}</div>
  );
  return nav.modo === "hoja" ? <div className="hoja-liga-contenido">{cuerpo}</div> : cuerpo;
}

export function Grupo({ iconos = false, children }: { iconos?: boolean; children: ReactNode }) {
  return <ul className={`cu-grupo${iconos ? " iconos" : ""}`}>{children}</ul>;
}

export function CabGrupo({ children }: { children: ReactNode }) {
  return <p className="cu-cab">{children}</p>;
}

export function Pie({
  children,
  mal = false,
  id,
  alerta = false,
}: {
  children: ReactNode;
  mal?: boolean;
  id?: string;
  alerta?: boolean;
}) {
  return (
    <p className={`cu-pie${mal ? " mal" : ""}`} id={id} role={alerta ? "alert" : "status"}>
      {children}
    </p>
  );
}

/** Campo de entrada de la app (`.cu-campo-app`): fondo surface2, radio 14, alto 50 y borde petróleo al enfocar. */
export function CampoCuenta({
  derecha,
  inputRef,
  className,
  ...resto
}: InputHTMLAttributes<HTMLInputElement> & { derecha?: ReactNode; inputRef?: Ref<HTMLInputElement> }) {
  return (
    <div className={`cu-campo-app${className ? ` ${className}` : ""}`}>
      <input ref={inputRef} {...resto} />
      {derecha}
    </div>
  );
}

export function Chevron() {
  return (
    <svg
      className="chev"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

const GLIFOS = {
  dosPasos: (
    <>
      <path d="M12 3.5 5.5 6v5.3c0 4 2.8 7.3 6.5 8.7 3.7-1.4 6.5-4.7 6.5-8.7V6z" />
      <path d="m9.2 12 2 2 3.7-3.8" />
    </>
  ),
  clave: (
    <>
      <circle cx="8.5" cy="15.5" r="3.5" />
      <path d="m11 13 7.5-7.5M15.5 8.5l2 2M13.5 10.5l1.5 1.5" />
    </>
  ),
  asistentes: (
    <>
      <path d="M9 7v4M15 7v4M7 11h10v2a5 5 0 0 1-10 0v-2Z" />
      <path d="M12 18v3" />
    </>
  ),
  avisos: (
    <>
      <path d="M6.5 10a5.5 5.5 0 1 1 11 0c0 4.2 1.6 5.5 1.6 5.5H4.9S6.5 14.2 6.5 10Z" />
      <path d="M10.2 19a1.9 1.9 0 0 0 3.6 0" />
    </>
  ),
  idioma: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M4 12h16M12 4c2.2 2.2 3.2 4.9 3.2 8s-1 5.8-3.2 8c-2.2-2.2-3.2-4.9-3.2-8s1-5.8 3.2-8Z" />
    </>
  ),
  descargar: <path d="M12 4.5v10M8 10.5l4 4 4-4M5.5 19h13" />,
  borrar: <path d="M5 7.5h14M9.5 7.5V5h5v2.5M7 7.5l.9 11.5h8.2L17 7.5" />,
  metodo: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M9.7 9.6a2.4 2.4 0 1 1 3.3 2.2c-.6.3-1 .8-1 1.4v.5M12 16.5v.3" />
    </>
  ),
  aprender: (
    <path d="M4.5 6h5.5a2 2 0 0 1 2 2v11a2 2 0 0 0-2-2H4.5zM19.5 6H14a2 2 0 0 0-2 2v11a2 2 0 0 1 2-2h5.5z" />
  ),
  estrategias: <path d="M3.5 19.5h17M6.5 19V13M12 19V6.5M17.5 19v-8" />,
  legal: (
    <>
      <path d="M7 4h6.5L17.5 8v12H7z" />
      <path d="M13.5 4v4h4M9.5 12.5h5.5M9.5 15.5h5.5" />
    </>
  ),
  plan: (
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
    </>
  ),
  panel: <path d="M4.5 5h6v8h-6zM13.5 5h6v4.5h-6zM13.5 12.5h6V19h-6zM4.5 16h6v3h-6z" />,
  bug: (
    <>
      <path d="M8 9.5a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0z" />
      <path d="M12 9.8V19M8.3 11 4.5 9.5M15.7 11 19.5 9.5M8.5 16.5 5 18.5M15.5 16.5 19 18.5M12 5.6V3.5M9.5 4.5 7.5 3M14.5 4.5 16.5 3" />
    </>
  ),
  salir: (
    <>
      <path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10" />
      <path d="M15 8l4 4-4 4M19 12H9" />
    </>
  ),
};
export type Glifo = keyof typeof GLIFOS;

/** Baldosa de icono de 30 px como en la app: una tinta; roja solo en lo que borra. */
export function Icono({ glifo, peligro = false }: { glifo: Glifo; peligro?: boolean }) {
  return (
    <span className={`cu-ico${peligro ? " peligro" : ""}`} data-glifo={glifo} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        {GLIFOS[glifo]}
      </svg>
    </span>
  );
}

type PropsCelda = { texto: string; valor?: string; icono?: Glifo; peligro?: boolean; etiqueta?: string };

/** Fila que baja a otra pantalla de Cuenta (empuja en la hoja; navega en la página). */
export function CeldaNav({
  a, texto, valor, icono, peligro = false, etiqueta, valorDebajo = false,
}: PropsCelda & { a: Pantalla; valorDebajo?: boolean }) {
  const { ir, actual } = useNavCuenta();
  return (
    <li>
      <button
        type="button"
        className={`cu-celda${icono ? " con-ico" : ""}${peligro ? " peligro" : ""}`}
        aria-label={etiqueta}
        aria-current={actual === a ? "page" : undefined}
        onClick={() => ir(a)}
      >
        {icono && <Icono glifo={icono} peligro={peligro} />}
        <span className="cu-txt">
          <b>{texto}</b>
          {valorDebajo && valor && <small className="valor">{valor}</small>}
        </span>
        {!valorDebajo && <span className="valor">{valor}</span>}
        <Chevron />
      </button>
    </li>
  );
}

/** Fila que sale de Cuenta (cómo funciona, legal, enlaces web): navegar cierra la hoja. */
export function CeldaEnlace({ href, texto, icono }: PropsCelda & { href: string }) {
  return (
    <li>
      <Link href={href} prefetch={false} className={`cu-celda${icono ? " con-ico" : ""}`}>
        {icono && <Icono glifo={icono} />}
        <span className="cu-txt"><b>{texto}</b></span>
        <Chevron />
      </Link>
    </li>
  );
}

export type AccionHojaCuenta = {
  clave: string;
  texto: string;
  lang?: string;
  activa?: boolean;
  desactivada?: boolean;
  onElegir: () => void;
};

const CHECK = (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);

/** Hoja de acciones inferior para elegir opciones (como HojaAcciones en la app). */
export function HojaAccionesCuenta({
  abierta,
  titulo,
  acciones,
  onCerrar,
}: {
  abierta: boolean;
  titulo: string;
  acciones: AccionHojaCuenta[];
  onCerrar: () => void;
}) {
  const t = useTranslations();

  if (!abierta) return null;

  return (
    <Hoja abierta titulo={titulo} accion={t("account_listo")} onCerrar={onCerrar}>
      <div className="cu-hoja-acc-lista" role="radiogroup" aria-label={titulo}>
        {acciones.map((a) => (
          <button
            key={a.clave}
            type="button"
            role="radio"
            aria-checked={Boolean(a.activa)}
            lang={a.lang}
            disabled={a.desactivada}
            className={`cu-hoja-acc-opcion${a.activa ? " activa" : ""}`}
            onClick={() => {
              onCerrar();
              a.onElegir();
            }}
          >
            <span>{a.texto}</span>
            {a.activa ? <span className="cu-hoja-acc-marca">{CHECK}</span> : null}
          </button>
        ))}
      </div>
    </Hoja>
  );
}

/** Aviso breve (cápsula neutra); se va solo a los 3,5 s. */
export function AvisoCuenta({ texto, onFin }: { texto: string | null; onFin: () => void }) {
  const finRef = useRef(onFin);
  useEffect(() => {
    finRef.current = onFin;
  });
  useEffect(() => {
    if (!texto) return;
    const id = window.setTimeout(() => finRef.current(), 3500);
    return () => window.clearTimeout(id);
  }, [texto]);
  return texto ? (
    <div className="cu-aviso" role="status">
      {texto}
    </div>
  ) : null;
}

function bajarArchivo(nombre: string, texto: string): void {
  const enlace = document.createElement("a");
  enlace.href = URL.createObjectURL(new Blob([texto], { type: "application/json" }));
  enlace.download = nombre;
  enlace.click();
  URL.revokeObjectURL(enlace.href);
}

const ARCHIVO_DATOS = "mis-datos-vennett.json";

/** Descarga de «Descargar mis datos» (panel y Borrar cuenta). */
export function useDescargarDatos(): { descargando: boolean; error: string | null; descargar: () => Promise<void> } {
  const t = useTranslations();
  const { avisar } = useNavCuenta();
  const [descargando, setDescargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const descargar = async () => {
    if (descargando) return;
    setDescargando(true);
    setError(null);
    const resultado = await exportarMisDatos();
    if ("error" in resultado) setError(resultado.error);
    else {
      bajarArchivo(ARCHIVO_DATOS, resultado.texto);
      avisar(t("account_descargado", { archivo: ARCHIVO_DATOS }));
    }
    setDescargando(false);
  };
  return { descargando, error, descargar };
}

/** Esqueleto con la forma de las tarjetas de Cuenta, como en la carga de la maqueta. */
export function EsqueletoCuenta() {
  const t = useTranslations();
  return (
    <div className="cu-esq-cards" role="status" aria-live="polite">
      <span className="sr-only">{t("common_cargando")}</span>
      <div aria-hidden="true" style={{ display: "contents" }}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="cu-esq-card">
            <span className="cu-esq" style={{ width: `${62 - i * 8}%`, height: 20 }} />
            <span className="cu-esq" style={{ width: `${88 - i * 6}%` }} />
            <span className="cu-esq" style={{ width: `${48 + i * 7}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Fila inerte con la forma de una celda de Cuenta: icono y rótulo reales, valor de hueso si se espera. */
function FilaEsq({ icono, texto, valorHueso, peligro = false, vennett = false }: {
  icono?: Glifo; texto: string; valorHueso?: number; peligro?: boolean; vennett?: boolean;
}) {
  return (
    <li>
      <span className={`cu-celda${icono || vennett ? " con-ico" : ""}${peligro ? " peligro" : ""}`}>
        {vennett ? <IconoVennett /> : icono ? <Icono glifo={icono} peligro={peligro} /> : null}
        <span className="cu-txt"><b>{texto}</b></span>
        {valorHueso ? <span className="cu-esq" style={{ width: valorHueso, height: 14 }} /> : null}
        <Chevron />
      </span>
    </li>
  );
}

/** Inicio de Cuenta en espera: rótulos reales y hueso solo donde el dato decide el valor. */
export function EsqueletoCuentaInicio() {
  const t = useTranslations();
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{t("common_cargando")}</span>
      <div>
        <ul className="cu-grupo cu-grupo-perfil">
          <li>
            <span className="cu-celda cu-yo">
              <span className="esqueleto-bloque" style={{ width: 44, height: 44, borderRadius: 999 }} />
              <span className="cu-txt">
                <span className="cu-esq" style={{ width: 150, height: 16 }} />
                <span className="cu-esq" style={{ width: 190, height: 13, marginTop: 6 }} />
              </span>
              <Chevron />
            </span>
          </li>
        </ul>
        {asistentesMcpHabilitado() && (
          <ul className="cu-grupo cu-grupo-asist">
            <FilaEsq vennett texto={t("app_cuenta_asistentes_titulo")} valorHueso={90} />
          </ul>
        )}
        <Grupo iconos>
          <FilaEsq icono="dosPasos" texto={t("account_verificacion")} />
          <FilaEsq icono="clave" texto={t("account_clave")} />
        </Grupo>
        <Grupo iconos>
          <FilaEsq icono="avisos" texto={t("account_avisos")} valorHueso={90} />
          <FilaEsq icono="idioma" texto={t("common_idioma")} valorHueso={70} />
        </Grupo>
        <Grupo iconos>
          <FilaEsq icono="descargar" texto={t("account_descargar_datos")} />
          <FilaEsq icono="borrar" peligro texto={t("account_borrar_cuenta")} />
        </Grupo>
      </div>
    </div>
  );
}

/** Menú lateral de escritorio en espera: los rótulos se saben, el perfil y los valores no. */
export function EsqueletoMenuCuenta() {
  const t = useTranslations();
  const locale = useLocale();
  const idioma = locale === "en" ? t("account_idioma_en") : t("account_idioma_es");
  const item = (glifo: Glifo, texto: string, peligro = false) => (
    <span className={`cu-dcitem${peligro ? " peligro" : ""}`}>
      <Icono glifo={glifo} peligro={peligro} />
      <span>{texto}</span>
    </span>
  );
  return (
    <div className="cu-side">
      <span className="cu-perfil">
        <span className="esqueleto-bloque" style={{ width: 40, height: 40, borderRadius: 999 }} />
        <span className="cu-perfil-txt">
          <span className="cu-esq" style={{ width: 120, height: 15 }} />
          <span className="cu-esq" style={{ width: 160, height: 12, marginTop: 6 }} />
        </span>
      </span>
      <div className="cu-dgrupo">
        <p className="cu-dgrupo-cab">{t("account_grupo_cuenta")}</p>
        {asistentesMcpHabilitado() && item("asistentes", t("app_cuenta_asistentes_titulo"))}
        {item("dosPasos", t("account_verificacion"))}
        {item("clave", t("account_clave"))}
        {item("avisos", t("account_avisos"))}
        {item("idioma", `${t("common_idioma")} (${idioma})`)}
        {item("descargar", t("account_descargar_datos"))}
        {item("borrar", t("account_borrar_cuenta"), true)}
      </div>
    </div>
  );
}

/** Nombre en la liga en espera (detalle de escritorio): título real, campo y pie de hueso. */
export function EsqueletoNombreCuenta() {
  const t = useTranslations();
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{t("common_cargando")}</span>
      <BarraCuenta titulo={t("app_cuenta_nombre_titulo")} />
      <CuerpoCuenta>
        <div className="cu-bloque">
          <span className="cu-esq" style={{ width: "100%", height: 50, borderRadius: 14 }} />
          <span className="cu-esq" style={{ width: "55%", height: 12, marginTop: 10 }} />
          <div className="cu-accion-bloque">
            <button type="button" className="cu-btn-app" disabled>{t("account_guardar")}</button>
          </div>
        </div>
      </CuerpoCuenta>
    </div>
  );
}
