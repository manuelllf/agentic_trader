"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { enviarIntencion, type Catalogo, type Mercado, type ReglaCatalogo, type ReglaElegida } from "@/lib/liga/api";
import { Hoja } from "../_ui/Hoja";
import { paramsPorDefecto } from "./cartera";
import { cifra } from "./reglaTexto";

const ORDEN_GRUPOS = [
  "tamano", "deuda", "precio", "dividendo", "crecimiento", "rentabilidad",
  "riesgo", "propiedad", "empresas", "sectores", "temas", "excluir",
];
const GRUPOS_NUEVOS: Record<string, string> = {
  empresas: "app_crear_grupo_empresas",
  temas: "app_crear_grupo_temas",
  excluir: "app_crear_grupo_excluir",
};

function normalizar(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

type Props = {
  abierta: boolean;
  catalogo: Catalogo;
  mercado: Mercado | null;
  reglas: ReglaElegida[];
  alCerrar: () => void;
  alAnadir: (regla: ReglaCatalogo, indiceNuevo: number) => void;
  alCambiarReglas: (reglas: ReglaElegida[], texto?: string) => void;
  alAvisar: (texto: string) => void;
};

/** Hoja «Añadir regla» con buscador, grupos del catálogo ampliado y «Sugerir una medida». */
export function HojaAnadir({
  abierta,
  catalogo,
  mercado,
  reglas,
  alCerrar,
  alAnadir,
  alCambiarReglas,
  alAvisar,
}: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";

  const [busca, setBusca] = useState("");
  const [modoMedida, setModoMedida] = useState(false);
  const [textoMedida, setTextoMedida] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [errorMedida, setErrorMedida] = useState<string | null>(null);

  function cerrarTodo() {
    setBusca("");
    setModoMedida(false);
    setTextoMedida("");
    setErrorMedida(null);
    alCerrar();
  }

  function etiquetaGrupo(grupo: string) {
    const clave = GRUPOS_NUEVOS[grupo] ?? `builder_grupo_${grupo}`;
    return t(clave);
  }

  const q = normalizar(busca.trim());
  const ofrecidas = catalogo.reglas.filter((r) => r.ofrecida !== false);
  const disponibles = ofrecidas.filter(
    (r) => !reglas.some((e) => e.clave === r.clave)
      && normalizar(`${r.titulo} ${r.grupo ?? ""} ${etiquetaGrupo(r.grupo ?? "otros")}`).includes(q),
  );
  const puesto = (g: string) => (ORDEN_GRUPOS.indexOf(g) + 1 || 99);
  const grupos = Array.from(new Set(disponibles.map((r) => r.grupo ?? "otros"))).sort((a, b) => puesto(a) - puesto(b));

  function poner(r: ReglaCatalogo) {
    const nuevas = [...reglas, { clave: r.clave, params: paramsPorDefecto(r) }];
    alCambiarReglas(nuevas, t("app_crear_regla_sumada"));
    setBusca("");
    alAnadir(r, nuevas.length - 1);
  }

  async function enviar() {
    if (!textoMedida.trim() || enviando) return;
    setEnviando(true);
    setErrorMedida(null);
    try {
      const err = await enviarIntencion(textoMedida.trim());
      if (err !== null) {
        setErrorMedida(err);
      } else {
        cerrarTodo();
        alAvisar(t("app_crear_medida_ok"));
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Hoja
      abierta={abierta}
      titulo={t(modoMedida ? "app_crear_sugerir_medida" : "builder_anadir_titulo")}
      accion={t("app_crear_listo")}
      atras={modoMedida ? { texto: t("app_crear_volver"), onAtras: () => setModoMedida(false) } : undefined}
      onCerrar={cerrarTodo}
    >
      <div className="cr-hoja-pad cr-hoja-anadir">
        {modoMedida ? (
          <div className="cr-medida-form">
            <textarea
              className="cr-busca-campo cr-medida-area"
              rows={3}
              maxLength={160}
              placeholder={t("app_crear_medida_placeholder")}
              aria-label={t("app_crear_sugerir_medida")}
              value={textoMedida}
              disabled={enviando}
              onChange={(e) => setTextoMedida(e.target.value)}
            />
            <p className="cr-mini">{t("app_crear_medida_sin_datos")}</p>
            {errorMedida && <p className="cr-error-inline" role="alert">{errorMedida}</p>}
            <button
              type="button"
              className="cr-boton cr-pastilla"
              disabled={enviando || !textoMedida.trim()}
              onClick={() => void enviar()}
            >
              {t("builder_intencion_enviar")}
            </button>
          </div>
        ) : (
          <div className="cr-anadir-lista">
            <input
              type="search"
              className="cr-busca-campo"
              value={busca}
              maxLength={120}
              autoComplete="off"
              placeholder={t("app_crear_buscar_en_reglas", { count: ofrecidas.length })}
              aria-label={t("builder_reglas_busca")}
              onChange={(e) => setBusca(e.target.value)}
            />

            {grupos.map((grupo) => (
              <div key={grupo} className="cr-anadir-grupo">
                <h3 className="cr-anadir-grupo-t">{etiquetaGrupo(grupo)}</h3>
                <div className="cr-hoja-lista">
                  {disponibles
                    .filter((r) => (r.grupo ?? "otros") === grupo)
                    .map((r) => {
                      const sola = mercado?.reglas?.[r.clave]?.sola;
                      return (
                        <button
                          key={r.clave}
                          type="button"
                          className="cr-hoja-fila cr-hoja-fila-btn"
                          onClick={() => poner(r)}
                        >
                          <span className="cr-hoja-fila-t">{r.titulo}</span>
                          {sola !== undefined && (
                            <span className="cr-hoja-fila-v num">{cifra(sola, locale)}</span>
                          )}
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}

            {disponibles.length === 0 && (
              <p className="cr-hoy-vacio">{t("builder_no_matching_filters")}</p>
            )}

            <button
              type="button"
              className="cr-enlace cr-accion-texto"
              onClick={() => setModoMedida(true)}
            >
              {t("app_crear_sugerir_medida")}
            </button>
          </div>
        )}
      </div>
    </Hoja>
  );
}
