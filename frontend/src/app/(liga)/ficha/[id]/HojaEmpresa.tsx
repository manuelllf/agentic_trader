"use client";

// Hoja de una empresa como PantallaEmpresa de la app: semana, impacto, filas planas, notas en barras y reglas.

import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { localeTag, normalizeLocale } from "@/i18n/locale";
import { getNotasEmpresa, type Ficha, type Receta, type RendimientoFicha } from "@/lib/liga/api";
import { useCache } from "@/lib/liga/cache";
import { porcentaje, signo } from "@vennett/liga-dominio";
import { Hoja } from "../../_ui/Hoja";
import { claseDe } from "../../liga/ListaRanking";

const NB = "\u00A0";

type RecetaExt = Receta & { nombres?: Record<string, string> };
type RendimientoExt = RendimientoFicha & { compras?: Record<string, number> };

const NOTAS = [
  ["negocio", "app_ficha_nota_negocio"],
  ["precio", "app_ficha_nota_precio"],
  ["deuda", "app_ficha_nota_deuda"],
  ["pronto", "app_ficha_nota_pronto"],
] as const;

export function HojaEmpresa({ ficha, ticker, onCerrar }: { ficha: Ficha; ticker: string | null; onCerrar: () => void }) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const etiqueta = localeTag(locale);
  const omega = ficha.casa === "omega";
  const { datos: notas } = useCache(
    ticker && !omega ? `notas:${ficha.id}:${ticker}` : null,
    () => getNotasEmpresa(ficha.id, ticker ?? ""),
  );

  const uno = new Intl.NumberFormat(etiqueta, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dos = new Intl.NumberFormat(etiqueta, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const diaMes = (valor: string) => new Intl.DateTimeFormat(etiqueta, { day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(valor)).replace(".", "");
  const precioTxt = (v: number | null | undefined) => (v == null ? "-" : `${dos.format(Number(v))}${NB}$`);

  const mercado = ficha.mercado ?? null;
  const rendimiento = (ficha.rendimiento ?? null) as RendimientoExt | null;
  const receta = (ficha.receta ?? null) as RecetaExt | null;
  const evidencia = omega ? null : rendimiento?.evidencia ?? null;
  const enEvidencia = ticker ? evidencia?.posiciones.find((p) => p.ticker === ticker) : undefined;
  const posicion = ticker ? ficha.posiciones.find((p) => p.ticker === ticker) : undefined;
  const nombreCorto = ticker ? (posicion?.nombre || receta?.nombres?.[ticker] || ticker) : "";
  const cotizacion = ticker ? mercado?.empresas[ticker] ?? null : null;
  const semana = cotizacion?.rentabilidad ?? null;
  const sp = mercado?.sp500 ?? null;
  const diff = semana != null && sp != null ? semana - sp : null;
  const precio = cotizacion?.precio ?? (omega && posicion?.precio != null ? Number(posicion.precio) : null);
  const compraMedia = ticker
    ? (rendimiento?.compras?.[ticker] ?? (posicion?.entrada_precio != null ? Number(posicion.entrada_precio) : null))
    : null;
  const peso = enEvidencia ? Number(enEvidencia.peso) : posicion?.peso != null ? Number(posicion.peso) : null;
  const rend = enEvidencia?.rendimiento;
  const formacion = evidencia?.formacion;
  const impacto = diff != null && peso != null ? (diff * peso) / 100 : null;

  let entro = "-";
  if (omega) {
    entro = posicion?.entrada_dia
      ? t("ficha_entro_omega", { date: diaMes(posicion.entrada_dia), price: precioTxt(compraMedia) })
      : "-";
  } else if (enEvidencia && formacion) {
    entro = t(enEvidencia.origen === "mantenida" ? "ficha_entro_antes" : "ficha_entro_en", { round: formacion.jornada_numero });
  }

  const desde = omega
    ? (posicion?.retorno == null ? "-" : porcentaje(Number(posicion.retorno), 1, locale))
    : compraMedia && precio != null
      ? porcentaje((precio / compraMedia - 1) * 100, 1, locale)
      : rend?.estado === "disponible" && rend.rentabilidad_pct != null
        ? rend.sp500_pct != null
          ? t("app_ficha_emp_desde_sp", {
            rent: porcentaje(rend.rentabilidad_pct, 1, locale),
            sp: porcentaje(rend.sp500_pct, 1, locale),
          })
          : porcentaje(rend.rentabilidad_pct, 1, locale)
        : "-";

  const filasDatos: [string, string][] = [
    ...(compraMedia != null ? [[t("app_ficha_emp_compra_media"), precioTxt(compraMedia)] as [string, string]] : []),
    [t("app_ficha_emp_precio"), precioTxt(precio)],
    ...(peso != null ? [[t("app_ficha_emp_peso"), `${uno.format(peso)}${NB}%`] as [string, string]] : []),
    [t(omega || compraMedia != null ? "app_ficha_emp_desde_compra" : "app_ficha_emp_desde_formacion"), desde],
    [t("app_ficha_emp_entro"), entro],
  ];

  const reglas = enEvidencia?.reglas ?? [];
  const cumplen = reglas.filter((r) => r.cumple === true).length;
  const nota = notas && typeof notas !== "string" ? notas : null;
  const claseDif = claseDe(diff);

  return (
    <Hoja abierta={!!ticker} titulo={nombreCorto} accion={t("builder_listo")} onCerrar={onCerrar}>
      {ticker && (
        <div className="fi-hoja-pad fi">
          {semana != null && (
            <div className="fi-emp-hero">
              <div className="fi-cifra compacta">
                <b className="num">{porcentaje(semana, 1, locale)}</b>
                <div className="fi-cifra-meta">
                  <span className="fi-cifra-sub">{t("app_ficha_esta_semana")}</span>
                  {diff != null && (
                    <span className={`fi-cifra-dif num ${claseDif || "igual"}-t`}>
                      {t("app_ficha_frente_sp_linea", { dif: signo(diff, 1, locale) })}
                    </span>
                  )}
                </div>
              </div>
              {impacto != null && peso != null && (
                <p className="fi-emp-impacto">
                  {t.rich(impacto >= 0 ? "app_ficha_emp_impacto_suma" : "app_ficha_emp_impacto_resta", {
                    peso: `${uno.format(peso)}${NB}%`,
                    puntos: dos.format(Math.abs(impacto)),
                    b: (c) => <b>{c}</b>,
                  })}
                </p>
              )}
            </div>
          )}

          <div className="fi-emp-tabla">
            {filasDatos.map(([etiq, valor], idx) => (
              <div key={etiq} className={`fi-plana${idx > 0 ? " sep" : ""}`}>
                <span className="fi-plana-etiq">{etiq}</span>
                <b className="fi-plana-val num">{valor}</b>
              </div>
            ))}
            {omega && posicion?.salida_dia != null && (
              <p className="fi-pie">
                {t("strategies_omega_exit_line", {
                  date: diaMes(posicion.salida_dia),
                  price: precioTxt(posicion.salida_precio != null ? Number(posicion.salida_precio) : null),
                })}
              </p>
            )}
            {rend && rend.estado === "disponible" && rend.rentabilidad_pct != null
              ? rend.incompleta && <p className="fi-pie">{t("strategies_evidence_missing_closes")}</p>
              : enEvidencia && <p className="fi-pie">{t("strategies_evidence_no_common_closes")}</p>}
          </div>

          {!omega && (
            <section className="fi-emp-sec">
              <h3 className="fi-h3">{t("app_ficha_emp_sus_notas")}</h3>
              {nota?.notas ? (
                <>
                  <div className="fi-barras">
                    {NOTAS.map(([clave, claveTexto]) => {
                      const n = Math.max(0, Math.min(100, Math.round(Number(nota.notas?.[clave] ?? 0))));
                      return (
                        <div className="fi-barra-fila" key={clave}>
                          <b className="fi-barra-num corto num">{n}</b>
                          <div className="fi-barra-pista">
                            <span className="fi-barra-relleno" style={{ width: `${n}%` }} aria-hidden="true" />
                            <span className="fi-barra-txt">{t(claveTexto)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {nota.dia && (
                    <p className="fi-pie">
                      {t("ficha_foto", { date: diaMes(nota.dia), round: nota.jornada, total: nota.jornada_total })}
                    </p>
                  )}
                </>
              ) : (
                <p className="fi-pie">{t("strategies_company_notes_none")}</p>
              )}
            </section>
          )}

          {!omega && !ficha.casa && enEvidencia && (
            <section className="fi-emp-sec">
              {reglas.length > 0 && (
                <>
                  <h3 className="fi-h3">{ficha.es_dueno ? t("app_ficha_emp_tus_reglas") : t("app_ficha_reglas_h")}</h3>
                  <div>
                    {reglas.map((r, i) => (
                      <div key={r.clave} className={`fi-plana${i > 0 ? " sep" : ""}`}>
                        <span className="fi-plana-titulo">{r.titulo}</span>
                        <span className={`fi-regla-est ${r.cumple === true ? "bien-t" : r.cumple === false ? "mal-t" : "muted-t"}`}>
                          {t(r.cumple === true ? "ficha_cumple" : r.cumple === false ? "ficha_no_cumple" : "ficha_sin_dato")}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              <p className="fi-pie">
                {t(enEvidencia.origen === "mantenida" ? "ficha_mantenida" : "ficha_elegida")}
                {reglas.length > 0 ? ` ${t("ficha_cumple_n", { ok: cumplen, total: reglas.length })}` : ""}
              </p>
            </section>
          )}

          <Link className="fi-enlace-plano" href="/como-funciona" replace>
            {t("app_ficha_emp_como_notas")}
          </Link>
        </div>
      )}
    </Hoja>
  );
}
