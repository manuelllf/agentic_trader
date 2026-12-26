import { useCallback, useMemo, type ReactNode } from "react";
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

export type Dependencias = { almacen: Almacen; red: Red; sesiones: Sesiones; versionApp: string; apiUrl: string; webUrl: string };
type Props = Dependencias & { alFallar: (reintentar: () => void) => ReactNode; children: ReactNode };

/** Orden: errores fuera de todo, luego red, sesión, consultas e idioma; el toast va dentro de todo. */
export function Proveedores({ almacen, red, sesiones, versionApp, apiUrl, webUrl, alFallar, children }: Props) {
  const cliente = useMemo(() => crearClienteConsultas(), []);
  const persistidor = useMemo(() => crearPersistidor(almacen, versionApp), [almacen, versionApp]);
  const opcionesPersistencia = useMemo(
    () => ({
      persister: persistidor,
      maxAge: 24 * 60 * 60 * 1000,
      buster: versionApp,
      dehydrateOptions: {
        // Excluye consultas efímeras (previas del editor, búsquedas) para no saturar SQLite síncrono.
        shouldDehydrateQuery: (q: { state: { status: string }; meta?: Record<string, unknown> }) =>
          q.state.status === "success" && q.meta?.persistir !== false,
      },
    }),
    [persistidor, versionApp],
  );

  // Al cambiar de cuenta o desaparecer la sesión (también sin pasar por salir a mano),
  // fuera el código ya canjeado y la caché entera, persistida incluida.
  const alCambiarDeUsuario = useCallback(() => {
    sesiones.olvidarCodigos();
    cliente.clear();
    persistidor.removeClient();
  }, [sesiones, cliente, persistidor]);

  return (
    <LimiteErrores alFallar={alFallar}>
      <ProveedorRed red={red}>
        <ProveedorSesion sesiones={sesiones} alCambiarDeUsuario={alCambiarDeUsuario}>
          <PersistQueryClientProvider client={cliente} persistOptions={opcionesPersistencia}>
            <ProveedorPreferencias almacen={almacen}>
              <ProveedorIdioma>
                <ProveedorApi apiUrl={apiUrl} sesiones={sesiones} webUrl={webUrl}>
                  <ProveedorToast>{children}</ProveedorToast>
                </ProveedorApi>
              </ProveedorIdioma>
            </ProveedorPreferencias>
          </PersistQueryClientProvider>
        </ProveedorSesion>
      </ProveedorRed>
    </LimiteErrores>
  );
}
