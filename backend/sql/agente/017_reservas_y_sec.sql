-- agente_017 · Reserva de presupuesto en curso y registro de presentaciones SEC ya avisadas.
-- La reserva vive aparte porque `agente.gasto` solo admite filas nuevas: al terminar la
-- llamada se apunta el gasto real allí y la reserva se borra. Sin la fila de reserva,
-- dos llamadas a la vez leerían el mismo total y pasarían el tope entre las dos.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table agente.reservas_presupuesto (
  id bigint generated always as identity primary key,
  fecha_ny date not null,
  modelo text not null,
  coste_usd numeric not null check (coste_usd >= 0),
  ejecucion_id bigint,
  creado timestamptz not null default now(),
  creado_por text not null default agente.actor(),
  actualizado_en timestamptz,
  actualizado_por text
);
create index reservas_presupuesto_fecha on agente.reservas_presupuesto (fecha_ny);

create trigger traza before update on agente.reservas_presupuesto
  for each row execute function agente.tocar_auditoria();

revoke all on agente.reservas_presupuesto from public;

-- Una presentación SEC se avisa una vez al día hasta que una sesión diaria la maneja:
-- `ultimo_dia` es el último día en que se avisó y `manejada` marca que ya hubo decisión.
create table agente.presentaciones_sec (
  accesion text primary key,
  ticker text not null,
  fecha date not null,
  ultimo_dia date not null,
  manejada boolean not null default false,
  creado timestamptz not null default now(),
  creado_por text not null default agente.actor(),
  actualizado_en timestamptz,
  actualizado_por text
);
create index presentaciones_sec_ticker on agente.presentaciones_sec (ticker);

create trigger traza before update on agente.presentaciones_sec
  for each row execute function agente.tocar_auditoria();

revoke all on agente.presentaciones_sec from public;
