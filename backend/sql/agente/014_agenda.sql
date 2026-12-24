-- agente_014 · Agenda de preguntas abiertas de investigación del agente, con prioridad y cierre.
-- El tope de 12 abiertas y la respuesta obligatoria al cerrar los aplica el código y la base.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table agente.preguntas (
  id bigint generated always as identity primary key,
  ticker text check (ticker is null or ticker ~ '^[A-Z0-9.\-]{1,12}$'),
  pregunta text not null check (length(btrim(pregunta)) between 1 and 1000),
  prioridad smallint not null default 3 check (prioridad between 1 and 5),
  motivo text not null check (length(btrim(motivo)) between 1 and 1000),
  criterio_cierre text not null check (length(btrim(criterio_cierre)) between 1 and 1000),
  estado text not null default 'abierta'
    check (estado in ('abierta', 'cerrada', 'descartada')),
  respuesta text check (respuesta is null or length(btrim(respuesta)) between 1 and 2000),
  motivo_descarte text
    check (motivo_descarte is null or length(btrim(motivo_descarte)) between 1 and 1000),
  cerrada_en timestamptz,
  creado timestamptz not null default now(),
  creado_por text not null default agente.actor(),
  actualizado_en timestamptz,
  actualizado_por text,
  check ((estado = 'abierta') = (cerrada_en is null)),
  check (estado <> 'cerrada' or respuesta is not null),
  check (estado = 'cerrada' or respuesta is null),
  check (estado <> 'descartada' or motivo_descarte is not null),
  check (estado = 'descartada' or motivo_descarte is null)
);
-- Una sola abierta con el mismo ticker (o sin ticker) y el mismo texto normalizado.
create unique index preguntas_abierta_unica on agente.preguntas
  (coalesce(ticker, ''), lower(btrim(pregunta))) where estado = 'abierta';
create index preguntas_abiertas on agente.preguntas (prioridad, id) where estado = 'abierta';
create index preguntas_cerradas on agente.preguntas (cerrada_en desc, id desc)
  where estado <> 'abierta';

create trigger traza before update on agente.preguntas
  for each row execute function agente.tocar_auditoria();

revoke all on agente.preguntas from public;
