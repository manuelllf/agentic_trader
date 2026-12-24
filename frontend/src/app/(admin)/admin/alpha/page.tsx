import AgenteRaiz from "./AgenteRaiz";
import { seccionDe, subDiarioDe } from "./vistas";

export default async function Page({ searchParams }: { searchParams: Promise<{ s?: string; v?: string }> }) {
  const { s, v } = await searchParams;
  return <AgenteRaiz inicial={seccionDe(s ?? v)} subInicial={subDiarioDe(s ? undefined : v)} />;
}
