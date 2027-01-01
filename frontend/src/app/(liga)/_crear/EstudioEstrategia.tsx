"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type {
  Catalogo,
  ContenidoBorrador,
  EmpresaElegida,
  EmpresaMuro,
  Mercado,
} from "@/lib/liga/api";
import { BarraPestanas, CabeceraApp } from "../_ui";
import { useLuzEscudo } from "../_ui/useLuzEscudo";
import { BarraInferior } from "./BarraInferior";
import { BloqueBuscaEmpresa } from "./BloqueBuscaEmpresa";
import { BloqueElige } from "./BloqueElige";
import { BloqueHoyEntran } from "./BloqueHoyEntran";
import { FaseFirmar } from "./FaseFirmar";
import { FrenteMercado } from "./FrenteMercado";
import { HojaAnadir } from "./HojaAnadir";
import { HojaAyudaEstudio } from "./HojaAyudaEstudio";
import { HojaCarteraViva } from "./HojaCarteraViva";
import { HojaEmpresaEstudio } from "./HojaEmpresaEstudio";
import { HojaMuroEmpresa } from "./HojaMuroEmpresa";
import { HojaPalabras } from "./HojaPalabras";
import { HojaPrioridad } from "./HojaPrioridad";
import { HojaRegla } from "./HojaRegla";
import { ManifiestoEditable } from "./ManifiestoEditable";
import { HuecosMuro, MuroEmpresas } from "./MuroEmpresas";
import { PESO_PREGUNTA, tinteEscudo, vistaPreviaEstudio } from "./cartera";
import type { EntradaEstudio, EstadoEstudio } from "./estado";
import {
  finalizarGuia,
  guardarGuia,
  leerGuia,
  marcarPaso,
  type EstadoGuia,
  type PasoGuia,
} from "./guia";
import { AvisoCrear, IconoInfo } from "./piezas";
import { cifra } from "./reglaTexto";
import { useEstadoEstudio } from "./useEstadoEstudio";
import { usePropuesta } from "./usePropuesta";

type Props = {
  catalogo: Catalogo;
  mercado: Mercado | null;
  inicial: { revision: number; contenido: ContenidoBorrador } | null;
  entrada?: EntradaEstudio | null;
  edicion?: { id: string; estado: EstadoEstudio };
  antes?: ReactNode;
  /** Empresas quitadas desde la cartera de la semana, fuera del estudio. */
  quitadasFuera?: string[];
  alRefrescarCatalogo: (fresco: Catalogo) => void;
  alVolverInicio?: (avisoTexto?: string) => void;
};

/** Estudio completo: muro de empresas, manifiesto editable, cartera y fase de firma. */
export function EstudioEstrategia({
  catalogo,
  mercado,
  inicial,
  entrada,
  edicion,
  antes,
  quitadasFuera,
  alRefrescarCatalogo,
  alVolverInicio,
}: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const nombreRef = useRef<HTMLInputElement>(null);

  const est = useEstadoEstudio({ catalogo, inicial, entrada, edicion, quitadasFuera, alVolverInicio });
  const propMas = usePropuesta(catalogo, edicion?.id, alRefrescarCatalogo);

  const [masTexto, setMasTexto] = useState("");
  const [hojaPalabras, setHojaPalabras] = useState(false);
  const [indiceRegla, setIndiceRegla] = useState<number | null>(null);
  const [hojaAnadir, setHojaAnadir] = useState(false);
  const [hojaPrioridad, setHojaPrioridad] = useState(false);
  const [hojaViva, setHojaViva] = useState(false);
  const [hojaAyuda, setHojaAyuda] = useState(false);
  const [empresaActiva, setEmpresaActiva] = useState<EmpresaElegida | undefined>(undefined);
  const [empresaMuro, setEmpresaMuro] = useState<EmpresaMuro | null>(null);
  const [guia, setGuia] = useState<EstadoGuia>(() => leerGuia());
  // Solo sigue activa si entró como primera vez desde la pantalla inicial.
  const guiaActiva = !edicion && !guia.omitida && guia.hechos.includes("paso_ejemplo");

  function guardarEstadoGuia(siguiente: EstadoGuia) {
    setGuia(siguiente);
    guardarGuia(siguiente);
  }

  function completarPaso(paso: PasoGuia) {
    if (!guiaActiva) return;
    const siguiente = marcarPaso(guia, paso);
    if (siguiente !== guia) guardarEstadoGuia(siguiente);
  }

  function finalizar() {
    if (!guiaActiva) return;
    guardarEstadoGuia(finalizarGuia(guia));
  }

  function abrirRegla(indice: number) {
    setIndiceRegla(indice);
    completarPaso("paso_regla");
  }

  function abrirEmpresa(empresa: EmpresaElegida) {
    setEmpresaActiva(empresa);
    completarPaso("paso_cartera");
  }

  const elegidas = est.previa?.elegidas ?? [];
  const cumplen = est.previa?.cumplen_reglas ?? (est.estado.reglas.length === 0 ? (mercado?.n ?? null) : null);
  const vistaPrevia = vistaPreviaEstudio({
    hayDatos: est.previa !== null,
    fallo: est.errorPrevia !== null,
    estado: est.previa?.estado ?? null,
    cumplen: est.previa?.cumplen_reglas ?? null,
    cumplenMercado: est.estado.reglas.length === 0 ? (mercado?.n ?? null) : null,
  });
  const tienePesos = catalogo.pesos.claves
    .filter((k) => k !== PESO_PREGUNTA)
    .some((k) => (est.estado.pesos[k] ?? 0) > 0);
  const puedeContinuar = est.estado.reglas.length > 0 && elegidas.length > 0 && tienePesos;
  const faltaDeclarar = est.estado.visibilidad === "publicada" && !est.estado.declara;

  function abrirPalabras(frase: string) {
    if (!frase.trim()) return;
    setMasTexto(frase);
    setHojaAnadir(false);
    setHojaPalabras(true);
    void propMas.proponer(frase);
  }

  function sumarPropuesta() {
    if (!propMas.propuesta) return;
    est.registrarNombres(propMas.propuesta.nombres);
    const nuevas = propMas.propuesta.items
      .filter((i) => i.activa && !est.estado.reglas.some((r) => r.clave === i.clave))
      .map((i) => ({ clave: i.clave, params: i.params }));
    setHojaPalabras(false);
    propMas.cancelar();
    setMasTexto("");
    if (nuevas.length === 0) {
      est.mostrarAviso(t("app_crear_ya_las_tenias"));
      return;
    }
    est.cambiarReglas(
      [...est.estado.reglas, ...nuevas],
      t("app_crear_reglas_anadidas", { count: nuevas.length }),
    );
  }

  function alTocarMuro(emp: EmpresaMuro) {
    completarPaso("paso_cartera");
    if (emp.estado === "entra") {
      const elegida = elegidas.find((e) => e.ticker === emp.ticker);
      if (elegida) {
        setEmpresaActiva(elegida);
        return;
      }
    }
    setEmpresaMuro(emp);
  }

  function alPulsarIzquierda() {
    if (est.fase === "firmar") {
      est.setFase("texto");
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (!est.editando && est.estado.reglas.length > 0) finalizar();
    void est.cerrar();
  }

  function irAFirmar() {
    est.setFase("firmar");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function alFirmar() {
    if (!est.estado.nombre.trim()) {
      est.setErrorNombre(true);
      requestAnimationFrame(() => nombreRef.current?.focus());
      return;
    }
    finalizar();
    void (est.editando ? est.guardarEdicion() : est.apuntarse());
  }

  const tituloCabecera = est.editando
    ? t("builder_edit_title")
    : est.fase === "firmar"
      ? t("app_crear_nombre_visibilidad")
      : t("builder_new_title");
  const mostrarCerrar = est.fase === "texto" && est.editando;
  const textoBotonPrincipal = est.fase === "texto"
    ? t(puedeContinuar || (est.cargandoPrevia && est.estado.reglas.length > 0) ? "app_crear_continuar" : "app_crear_anade_una_regla")
    : est.ocupado
      ? t("builder_saving")
      : t(est.editando ? "app_crear_guardar" : "app_crear_apuntarla");
  const colorHalo = est.editando || est.fase === "firmar" ? tinteEscudo(est.estado.escudo) : undefined;
  useLuzEscudo(est.editando ? tinteEscudo(est.estado.escudo) : null);

  return (
    <main className="scroll lv-pagina cr cr-en-estudio" data-luz-escudo={est.editando ? "1" : undefined}>
      <div
        className={`cr-halo${est.fase === "firmar" ? " intenso" : ""}`}
        style={colorHalo ? ({ "--cr-halo": colorHalo } as CSSProperties) : undefined}
        aria-hidden="true"
      />

      <CabeceraApp
        className="cr-est-cab"
        sinCampana
        titulo={tituloCabecera}
        volver={{
          etiqueta: t("app_crear_volver"),
          onClick: alPulsarIzquierda,
          icono: mostrarCerrar ? "cerrar" : "atras",
          desactivado: est.ocupado,
          className: "cr-est-cab-btn",
        }}
        derecha={(
          <button
            type="button"
            className="cab-icono cr-est-cab-btn"
            aria-label={t("builder_ayuda_paso_aria")}
            aria-haspopup="dialog"
            onClick={() => setHojaAyuda(true)}
          >
            <IconoInfo />
          </button>
        )}
      />

      {est.fase === "texto" ? (
        <div className="cr-est-rejilla">
          <div className="cr-est-muro-bloque">
            <div className="cr-est-muro-cab">
              <div className="cr-cifra-fila">
                {vistaPrevia === "datos" && cumplen !== null ? (
                  <>
                    <span className="cr-cifra-grande num">{cifra(cumplen, locale)}</span>
                    <span className="cr-cifra-texto">
                      {est.estado.reglas.length > 0
                        ? t("app_crear_cumplen_estudio", { count: cumplen })
                        : t("app_crear_en_mercado")}
                    </span>
                  </>
                ) : vistaPrevia === "error" ? (
                  <span className="cr-error-inline" role="alert" style={{ marginTop: 0 }}>
                    {t("app_error_generico")}
                  </span>
                ) : (
                  <>
                    <span className="cr-esq" aria-hidden="true" style={{ width: 92, height: 42, borderRadius: 8 }} />
                    <span className="cr-esq" aria-hidden="true" style={{ width: 130, height: 15 }} />
                    <span className="sr-only" role="status" aria-live="polite">{t("common_cargando")}</span>
                  </>
                )}
              </div>
              <button
                type="button"
                className="cr-boton cr-pastilla cr-est-continuar-esc"
                disabled={!puedeContinuar}
                onClick={irAFirmar}
              >
                {textoBotonPrincipal}
              </button>
            </div>
            <section className="cr-muro-card">
              {est.cargandoPrevia && !est.previa
                ? <HuecosMuro entran={est.estado.n_empresas} />
                : <MuroEmpresas conocidas={est.previa?.conocidas} elegidas={elegidas} alTocar={alTocarMuro} />}
            </section>
          </div>

          <div className="cr-est-controles">
            {antes}
            <div>
              <ManifiestoEditable
                reglas={est.estado.reglas}
                catalogo={catalogo}
                nombres={est.nombres}
                alTocarRegla={abrirRegla}
                alAnadirRegla={() => setHojaAnadir(true)}
              />
            </div>

            <BloqueElige
              catalogo={catalogo}
              reglas={est.estado.reglas}
              nEmpresas={est.estado.n_empresas}
              reparto={est.estado.reparto}
              maxPorSector={est.estado.max_por_sector}
              cadaDia1={est.estado.cadaDia1}
              pesos={est.estado.pesos}
              alCambiar={(cambios) => {
                est.actualizar(cambios);
                completarPaso("paso_elige");
              }}
              alAjustarPrioridad={() => setHojaPrioridad(true)}
            />

            {est.errorPrevia && <p role="alert" className="cr-error-inline">{est.errorPrevia}</p>}
            {est.errorGuardado && <p role="alert" className="cr-error-inline">{est.errorGuardado}</p>}
            {est.error && <p role="alert" className="cr-error-inline">{est.error}</p>}
          </div>

          <div className={`cr-est-cartera${est.cargandoPrevia ? " cargando" : ""}`}>
            <BloqueHoyEntran
              previa={est.previa}
              fallo={est.errorPrevia !== null}
              nEmpresas={est.estado.n_empresas}
              sectores={catalogo.sectores}
              excluidas={est.estado.excluidas}
              nombres={est.nombres}
              alAbrirEmpresa={abrirEmpresa}
              alExcluir={est.excluirEmpresa}
              alRecuperar={est.recuperarEmpresa}
            />

            {elegidas.length > 0 && (
              <FrenteMercado perfil={est.previa?.perfil} sectores={catalogo.sectores} />
            )}
          </div>

          <div className="cr-est-busca">
            <BloqueBuscaEmpresa receta={est.recetaActual} elegidas={elegidas} />
          </div>
        </div>
      ) : (
        <div className="cr-est-firmar">
          <FaseFirmar
            estado={est.estado}
            catalogo={catalogo}
            previa={est.previa}
            nombres={est.nombres}
            errorNombre={est.errorNombre}
            editando={est.editando}
            ocupado={est.ocupado}
            faltaDeclarar={faltaDeclarar}
            nombreRef={nombreRef}
            alCambiar={est.actualizar}
            alLimpiarErrorNombre={() => est.setErrorNombre(false)}
            alFirmar={alFirmar}
            alGuardarLista={!est.editando ? () => {
              finalizar();
              void est.guardarLista();
            } : undefined}
          />
          {est.errorGuardado && <p role="alert" className="cr-error-inline">{est.errorGuardado}</p>}
          {est.error && <p role="alert" className="cr-error-inline">{est.error}</p>}
        </div>
      )}

      <BarraInferior
        entran={elegidas.length}
        cumplen={cumplen}
        fallo={vistaPrevia === "error"}
        textoBoton={textoBotonPrincipal}
        deshabilitado={est.fase === "texto" ? !puedeContinuar : est.ocupado || faltaDeclarar}
        alAbrirCartera={() => {
          completarPaso("paso_cartera");
          setHojaViva(true);
        }}
        alPulsarBoton={() => {
          if (est.fase === "texto") irAFirmar();
          else alFirmar();
        }}
      />

      <HojaRegla
        catalogo={catalogo}
        mercado={mercado}
        previa={est.previa}
        reglas={est.estado.reglas}
        indice={indiceRegla}
        nombres={est.nombres}
        alCerrar={() => setIndiceRegla(null)}
        alCambiarReglas={est.cambiarReglas}
        alAvisar={est.mostrarAviso}
      />

      <HojaAnadir
        abierta={hojaAnadir}
        catalogo={catalogo}
        mercado={mercado}
        reglas={est.estado.reglas}
        alCerrar={() => setHojaAnadir(false)}
        alAnadir={(reglaDef, idxNuevo) => {
          setHojaAnadir(false);
          const tieneAjuste = reglaDef.parametros.length > 0 || reglaDef.forma === "lista" || reglaDef.forma === "empresas";
          if (tieneAjuste) setTimeout(() => abrirRegla(idxNuevo), 50);
        }}
        alCambiarReglas={est.cambiarReglas}
        alAvisar={est.mostrarAviso}
        alUsarPalabras={abrirPalabras}
        quedan={propMas.quedan}
        enEstrategia={est.editando}
      />

      <HojaPrioridad
        abierta={hojaPrioridad}
        catalogo={catalogo}
        pesos={est.estado.pesos}
        alCambiar={(pesos) => {
          est.actualizar({ pesos });
          completarPaso("paso_elige");
        }}
        alCerrar={() => setHojaPrioridad(false)}
      />

      <HojaCarteraViva
        abierta={hojaViva}
        previa={est.previa}
        sectores={catalogo.sectores}
        nEmpresas={est.estado.n_empresas}
        alAbrirEmpresa={abrirEmpresa}
        alCerrar={() => setHojaViva(false)}
      />

      <HojaEmpresaEstudio
        empresa={empresaActiva}
        sectores={catalogo.sectores}
        alCambiar={est.excluirEmpresa}
        alCerrar={() => setEmpresaActiva(undefined)}
      />

      <HojaMuroEmpresa
        empresa={empresaMuro}
        receta={est.recetaActual}
        excluida={empresaMuro ? est.estado.excluidas.includes(empresaMuro.ticker) : false}
        alRecuperar={est.recuperarEmpresa}
        alCerrar={() => setEmpresaMuro(null)}
      />

      <HojaPalabras
        abierta={hojaPalabras}
        frase={masTexto}
        catalogo={catalogo}
        pensando={propMas.pensando}
        propuesta={propMas.propuesta}
        error={propMas.error}
        alAlternar={propMas.alternar}
        alSumar={sumarPropuesta}
        alCerrar={() => {
          setHojaPalabras(false);
          propMas.cancelar();
        }}
      />

      <HojaAyudaEstudio abierta={hojaAyuda} alCerrar={() => setHojaAyuda(false)} />

      {est.aviso && (
        <AvisoCrear
          key={est.aviso.id}
          texto={est.aviso.texto}
          onDeshacer={est.aviso.deshacer}
          etiquetaDeshacer={t("builder_undo")}
          onFin={est.limpiarAviso}
        />
      )}

      <BarraPestanas />
    </main>
  );
}
