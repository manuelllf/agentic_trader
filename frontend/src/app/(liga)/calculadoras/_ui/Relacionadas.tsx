import Link from "@/components/Enlace";
import { activosDisponibles } from "@/lib/liga/activos";
import { otrasCalculadoras } from "../catalogo";
import type { TraductorCalc } from "./formato";
import { IconoCalculadora } from "./IconosCalc";

export async function Relacionadas({
  slugActual,
  t,
  conActivos,
}: {
  slugActual: string;
  t: TraductorCalc;
  conActivos?: boolean;
}) {
  const mostrarActivos = conActivos ?? (slugActual !== "activos" ? await activosDisponibles() : false);
  const otras = otrasCalculadoras(slugActual, mostrarActivos);
  return (
    <section className="calc-relacionadas">
      <h2>{t("calc_relacionadas_titulo")}</h2>
      <div className="calc-grid-tarjetas">
        {otras.map((c) => (
          <Link key={c.slug} prefetch={false} className="calc-tarjeta" href={c.ruta}>
            <span className="calc-tile">
              <IconoCalculadora />
            </span>
            <h3>{t(c.claveNombre)}</h3>
            <p>{t(c.claveTarjetaDesc)}</p>
            <span className="calc-enlace-texto">{t("calc_indice_calcular")}</span>
          </Link>
        ))}
      </div>
      <p className="calc-ver-todas">
        <Link prefetch={false} className="calc-btn" href="/calculadoras">
          {t("calc_ver_todas")}
        </Link>
      </p>
    </section>
  );
}
