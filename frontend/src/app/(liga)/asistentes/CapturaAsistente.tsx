// Hueco de captura real: pinta la imagen cuando hay ruta y, mientras no la haya, un marcador neutro.
export type MarcoCaptura = "portatil" | "movil";

export function CapturaAsistente({
  tipo,
  src,
  alt,
  etiqueta,
  pendiente,
}: {
  tipo: MarcoCaptura;
  src?: string | null;
  alt: string;
  etiqueta: string;
  pendiente: string;
}) {
  const ruta = src?.trim();
  return (
    <figure className={`asist-captura asist-captura-${tipo}`}>
      <div className="asist-marco">
        <div className="asist-pantalla">
          {ruta ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={ruta} alt={alt} loading="lazy" decoding="async" />
          ) : (
            <span className="asist-pendiente">{pendiente}</span>
          )}
        </div>
      </div>
      <figcaption>{etiqueta}</figcaption>
    </figure>
  );
}

export default CapturaAsistente;
