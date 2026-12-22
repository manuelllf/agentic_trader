import { MensajesCliente } from "@/i18n/MensajesCliente";
import { ProveedorHojaCuenta } from "../cuenta/HojaCuenta";
import { Lateral } from "../_ui/Lateral";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <MensajesCliente ambito="crear">
      <Lateral />
      <ProveedorHojaCuenta>{children}</ProveedorHojaCuenta>
    </MensajesCliente>
  );
}
