import { MensajesCliente } from "@/i18n/MensajesCliente";
import { ProveedorHojaCuenta } from "../cuenta/HojaCuenta";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <MensajesCliente ambito="crear">
      <ProveedorHojaCuenta>{children}</ProveedorHojaCuenta>
    </MensajesCliente>
  );
}
