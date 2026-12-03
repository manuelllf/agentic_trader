import { useMemo, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import type { Almacen, Red, Sesiones } from "./plataforma/puertos";
import { crearClienteConsultas, crearPersistidor } from "./consultas/cliente";
import { ProveedorIdioma } from "./idioma/Idioma";
import { ProveedorApi } from "./api/Api";
import { LimiteErrores } from "./errores/LimiteErrores";
import { ProveedorRed } from "./red/RedProvider";
import { ProveedorSesion } from "./sesion/SesionProvider";
import { ProveedorToast } from "./toast/ProveedorToast";
import { ProveedorPreferencias } from "./preferencias/Preferencias";

export type Dependencias = { almacen: Almacen; red: Red; sesiones: Sesiones; versionApp: string; apiUrl: string };
type Props = Dependencias & { alFallar: (reintentar: () => void) => ReactNode; children: ReactNode };

/** Orden: errores fuera de todo, luego red, sesión, consultas e idioma; el toast va dentro de todo. */
export function Proveedores({ almacen, red, sesiones, versionApp, apiUrl, alFallar, children }: Props) {
  const cliente = useMemo(() => crearClienteConsultas(), []);
  const persistidor = useMemo(() => crearPersistidor(almacen, versionApp), [almacen, versionApp]);

  return (
    <LimiteErrores alFallar={alFallar}>
      <ProveedorRed red={red}>
        <ProveedorSesion sesiones={sesiones}>
          <PersistQueryClientProvider client={cliente} persistOptions={{ persister: persistidor, maxAge: 24 * 60 * 60 * 1000, buster: versionApp }}>
            <QueryClientProvider client={cliente}>
              <ProveedorIdioma>
                <ProveedorApi apiUrl={apiUrl} sesiones={sesiones}>
                  <ProveedorPreferencias almacen={almacen}>
                    <ProveedorToast>{children}</ProveedorToast>
                  </ProveedorPreferencias>
                </ProveedorApi>
              </ProveedorIdioma>
            </QueryClientProvider>
          </PersistQueryClientProvider>
        </ProveedorSesion>
      </ProveedorRed>
    </LimiteErrores>
  );
}
