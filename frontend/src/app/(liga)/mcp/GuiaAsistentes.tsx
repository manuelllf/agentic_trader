"use client";

import { useState, type KeyboardEvent } from "react";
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
};

async function copiarTexto(texto: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(texto);
  } catch {
    // Sin acceso al portapapeles en contextos restringidos.
  }
}

export function GuiaAsistentes({
  proveedores,
  etiquetas,
}: {
  proveedores: GuiaProveedor[];
  etiquetas: EtiquetasGuia;
}) {
  const [activo, setActivo] = useState<ProveedorId>(proveedores[0]?.id ?? "claude");
  const [copiadoUrl, setCopiadoUrl] = useState(false);
  const [copiadoCliente, setCopiadoCliente] = useState(false);

  const elegir = (id: ProveedorId) => {
    setActivo(id);
    setCopiadoCliente(false);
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

  const copiarDireccion = async () => {
    await copiarTexto(etiquetas.urlMcp);
    setCopiadoUrl(true);
  };

  const copiarCliente = async (clientId: string) => {
    await copiarTexto(clientId);
    setCopiadoCliente(true);
  };

  return (
    <>
      <div className="asist-url-strip">
        <div className="asist-url-strip-l">
          <small>{etiquetas.direccion}</small>
          <code>{etiquetas.urlMcp}</code>
        </div>
        <button type="button" className="asist-btn asist-btn-sec asist-btn-sm" onClick={() => void copiarDireccion()}>
          {copiadoUrl ? `${etiquetas.direccionCopiada} ✓` : etiquetas.copiarDireccion}
        </button>
      </div>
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
              <button type="button" className="asist-codigo" onClick={() => void copiarCliente(prov.clientId!)}>
                <code>{prov.clientId}</code>
                <span>{copiadoCliente ? `${etiquetas.clienteCopiado} ✓` : etiquetas.copiarCliente}</span>
              </button>
            </div>
          )}
          <p className="asist-guia-nota">{prov.nota}</p>
        </div>
      ))}
    </>
  );
}
