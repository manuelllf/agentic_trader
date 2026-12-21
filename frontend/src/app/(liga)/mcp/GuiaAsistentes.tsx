"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MarcaProveedor, type ProveedorId } from "../cuenta/asistentes/proveedores";

export type GuiaProveedor = {
  id: ProveedorId;
  nombre: string;
  web: string;
  disp: string;
  pasos: string[];
  nota: string;
  clientId?: string;
};

export type EtiquetasGuia = {
  urlMcp: string;
  direccion: string;
  copiarDireccion: string;
  direccionCopiada: string;
  tabsAria: string;
  idCliente: string;
  copiarCliente: string;
  clienteCopiado: string;
  copiaFallo: string;
};

// Sin portapapeles o con permiso denegado, la copia falla de verdad: nada de fingir el éxito.
async function copiarTexto(texto: string): Promise<void> {
  if (!navigator.clipboard?.writeText) throw new Error("sin portapapeles");
  await navigator.clipboard.writeText(texto);
}

type EstadoCopia = "reposo" | "ok" | "mal";

/** Icono de copiar que se cruza con la marca difuminándose, como en la maqueta. */
function IconoCopia() {
  return (
    <span className="sg-copia-ico" aria-hidden="true">
      <svg className="sg-ico-copy" viewBox="0 0 24 24">
        <rect x="9" y="9" width="11" height="11" rx="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </svg>
      <svg className="sg-ico-check" viewBox="0 0 24 24">
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      </svg>
    </span>
  );
}

/** Una dirección MCP con su botón de copiar. */
export function FranjaDireccion({ url, etiqueta, copiar, copiada, fallo }: {
  url: string; etiqueta: string; copiar: string; copiada: string; fallo: string;
}) {
  const [estado, setEstado] = useState<EstadoCopia>("reposo");
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (temporizador.current) clearTimeout(temporizador.current);
  }, []);

  const copiarDireccion = async () => {
    try {
      await copiarTexto(url);
      setEstado("ok");
    } catch {
      setEstado("mal");
    } finally {
      if (temporizador.current) clearTimeout(temporizador.current);
      temporizador.current = setTimeout(() => setEstado("reposo"), 2600);
    }
  };

  return (
    <div className="asist-url-strip">
      <div className="asist-url-strip-l">
        <small>{etiqueta}</small>
        <code>{url}</code>
      </div>
      <button
        type="button"
        className={`asist-btn asist-btn-sec asist-btn-sm${estado === "ok" ? " sg-copiando-ok" : estado === "mal" ? " sg-copiando-mal" : ""}`}
        onClick={() => void copiarDireccion()}
      >
        <IconoCopia />
        <span>{estado === "ok" ? copiada : estado === "mal" ? fallo : copiar}</span>
      </button>
    </div>
  );
}

export function GuiaAsistentes({
  proveedores,
  etiquetas,
}: {
  proveedores: GuiaProveedor[];
  etiquetas: EtiquetasGuia;
}) {
  const [activo, setActivo] = useState<ProveedorId>(proveedores[0]?.id ?? "claude");
  const [estadoCliente, setEstadoCliente] = useState<EstadoCopia>("reposo");
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (temporizador.current) clearTimeout(temporizador.current);
  }, []);

  const alTerminar = (poner: (e: EstadoCopia) => void) => {
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => poner("reposo"), 2600);
  };

  const elegir = (id: ProveedorId) => {
    setActivo(id);
    setEstadoCliente("reposo");
  };

  const moverTab = (evento: KeyboardEvent<HTMLButtonElement>, indice: number) => {
    const desplazamiento = evento.key === "ArrowRight" || evento.key === "ArrowDown"
      ? 1
      : evento.key === "ArrowLeft" || evento.key === "ArrowUp"
        ? -1
        : 0;
    if (desplazamiento === 0) return;
    evento.preventDefault();
    const siguiente = proveedores[(indice + desplazamiento + proveedores.length) % proveedores.length];
    elegir(siguiente.id);
    document.getElementById(`asist-tab-${siguiente.id}`)?.focus();
  };

  const copiarCliente = async (clientId: string) => {
    try {
      await copiarTexto(clientId);
      setEstadoCliente("ok");
    } catch {
      setEstadoCliente("mal");
    } finally {
      alTerminar(setEstadoCliente);
    }
  };

  return (
    <>
      <FranjaDireccion url={etiquetas.urlMcp} etiqueta={etiquetas.direccion} copiar={etiquetas.copiarDireccion}
        copiada={etiquetas.direccionCopiada} fallo={etiquetas.copiaFallo} />
      <div className="asist-guia-tabs" role="tablist" aria-label={etiquetas.tabsAria}>
        {proveedores.map((prov, indice) => {
          const activa = prov.id === activo;
          return (
            <button
              key={prov.id}
              id={`asist-tab-${prov.id}`}
              type="button"
              className="asist-guia-tab"
              role="tab"
              aria-selected={activa}
              aria-controls={`asist-panel-${prov.id}`}
              tabIndex={activa ? 0 : -1}
              onClick={() => elegir(prov.id)}
              onKeyDown={(evento) => moverTab(evento, indice)}
            >
              <MarcaProveedor proveedor={prov.id} />
              <span className="asist-guia-tab-t">
                <b>{prov.nombre}</b>
                <small>{prov.web}</small>
              </span>
            </button>
          );
        })}
      </div>
      {proveedores.map((prov) => (
        <div
          key={prov.id}
          id={`asist-panel-${prov.id}`}
          className="asist-guia-card"
          role="tabpanel"
          aria-labelledby={`asist-tab-${prov.id}`}
          hidden={prov.id !== activo}
        >
          <div className="asist-guia-cab">
            <h3>{prov.nombre}</h3>
            <p>{prov.disp}</p>
          </div>
          <ol className="asist-pasos">
            {prov.pasos.map((paso, i) => (
              <li key={i} className="asist-paso">
                <b>{i + 1}</b>
                <span>{paso}</span>
              </li>
            ))}
          </ol>
          {prov.clientId && (
            <div className="asist-cliente">
              <p className="asist-cliente-cab">{etiquetas.idCliente}</p>
              <button
                type="button"
                className={`asist-codigo${estadoCliente === "ok" ? " sg-copiando-ok" : estadoCliente === "mal" ? " sg-copiando-mal" : ""}`}
                onClick={() => void copiarCliente(prov.clientId!)}
              >
                <code>{prov.clientId}</code>
                <IconoCopia />
                <span>
                  {estadoCliente === "ok" ? etiquetas.clienteCopiado : estadoCliente === "mal" ? etiquetas.copiaFallo : etiquetas.copiarCliente}
                </span>
              </button>
            </div>
          )}
          <p className="asist-guia-nota">{prov.nota}</p>
        </div>
      ))}
    </>
  );
}
