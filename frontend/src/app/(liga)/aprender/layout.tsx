import { MensajesCliente } from "@/i18n/MensajesCliente";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <MensajesCliente ambito="aprender">{children}</MensajesCliente>;
}
