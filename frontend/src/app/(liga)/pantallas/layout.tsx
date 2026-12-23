import { MensajesCliente } from "@/i18n/MensajesCliente";
import "../_portada/portada.css";
import "../calculadoras/_ui/calculadoras.css";
import "./_ui/pantallas.css";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <MensajesCliente ambito="pantallas">{children}</MensajesCliente>;
}
