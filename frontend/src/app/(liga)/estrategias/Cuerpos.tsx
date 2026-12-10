import type { getTranslations } from "next-intl/server";
import type { ClaveCasa } from "../_ui/casa";
import { FiguraAlpha, FiguraLambda, FiguraOmega } from "./Figuras";

type Traducciones = Awaited<ReturnType<typeof getTranslations>>;

function Pasos({ t, claves }: { t: Traducciones; claves: string[] }) {
  return (
    <ol className="cu-grupo numerado">
      {claves.map((base, i) => (
        <li key={base}>
          <div className="pg-paso">
            <span className="n">{i + 1}</span>
            <b>{t(`${base}_t`)}</b>
            <p>{t(`${base}_d`)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Celdas({ items }: { items: { titulo: string; texto: string }[] }) {
  return (
    <ul className="cu-grupo">
      {items.map(x => (
        <li key={x.titulo}>
          <div className="cu-celda texto"><b>{x.titulo}</b><span>{x.texto}</span></div>
        </li>
      ))}
    </ul>
  );
}

/** El cuerpo de cada estrategia: sus pasos, su figura y lo que no hace. Los textos van por clave, en es y en. */
export function CuerpoEstrategia({ clave, t }: { clave: ClaveCasa; t: Traducciones }) {
  if (clave === "alpha") return <>
    <h2 className="pg-sec">{t("estr_alpha_decide")}</h2>
    <Pasos t={t} claves={["estr_alpha_p1", "estr_alpha_p2", "estr_alpha_p3", "estr_alpha_p4", "estr_alpha_p5"]} />
    <FiguraAlpha empresa={letra => t("estr_alpha_empresa", { letra })} caja={t("estr_alpha_caja")} pie={t("estr_alpha_fig_pie")} />
    <h2 className="pg-sec">{t("estr_alpha_liga_t")}</h2>
    <p className="pg-txt">{t("estr_alpha_liga_d")}</p>
    <h2 className="pg-sec">{t("estr_alpha_no_t")}</h2>
    <Celdas items={[1, 2, 3].map(i => ({ titulo: t(`estr_alpha_no${i}_t`), texto: t(`estr_alpha_no${i}_d`) }))} />
  </>;

  if (clave === "omega") return <>
    <h2 className="pg-sec">{t("estr_omega_entra")}</h2>
    <Pasos t={t} claves={["estr_omega_e1", "estr_omega_e2", "estr_omega_e3"]} />
    <h2 className="pg-sec">{t("estr_omega_sale")}</h2>
    <Celdas items={[1, 2, 3].map(i => ({ titulo: t(`estr_omega_s${i}`), texto: t(`estr_omega_s${i}_v`) }))} />
    <p className="pg-txt">{t("estr_omega_sale_d")}</p>
    <h2 className="pg-sec">{t("estr_omega_hueco")}</h2>
    <FiguraOmega pie={t("estr_omega_fig_pie")} etiquetas={{
      base: t("estr_omega_svg_base"), entrada: t("estr_omega_svg_entrada"), sesiones: t("estr_omega_svg_sesiones"),
      objetivo: t("estr_omega_svg_objetivo"), venta: t("estr_omega_svg_venta"), dia0: t("estr_omega_svg_dia0"),
      tope: t("estr_omega_svg_tope"), aria: t("estr_omega_svg_aria"),
    }} />
    <h2 className="pg-sec">{t("estr_omega_mide_t")}</h2>
    <p className="pg-txt">{t("estr_omega_mide_d")}</p>
    <h2 className="pg-sec">{t("estr_omega_no_t")}</h2>
    <Celdas items={[1, 2, 3].map(i => ({ titulo: t(`estr_omega_no${i}_t`), texto: t(`estr_omega_no${i}_d`) }))} />
  </>;

  return <>
    <h2 className="pg-sec">{t("estr_lambda_elige")}</h2>
    <Pasos t={t} claves={["estr_lambda_p1", "estr_lambda_p2", "estr_lambda_p3", "estr_lambda_p4", "estr_lambda_p5"]} />
    <h2 className="pg-sec">{t("estr_lambda_no_t")}</h2>
    <Celdas items={[1, 2, 3, 4].map(i => ({ titulo: t(`estr_lambda_c${i}_t`), texto: t(`estr_lambda_c${i}_d`) }))} />
    <FiguraLambda aria={t("estr_lambda_aria")} pie={t("estr_lambda_fig_pie")} />
    <h2 className="pg-sec">{t("estr_lambda_cambia_t")}</h2>
    <p className="pg-txt">{t("estr_lambda_cambia_d")}</p>
  </>;
}
