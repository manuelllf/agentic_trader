-- agente_013 · Tesis medibles del agente: precio, objetivo, invalidación, fecha límite y confianza.
-- La referencia la pone el código (último cierre guardado al crearla) y la puntuación también: sin IA.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table agente.tesis (
  id bigint generated always as identity primary key,
  decision_id bigint not null references agente.decisiones (id),
  ticker text not null,
  texto text not null default '',
  precio_referencia numeric not null check (precio_referencia > 0),
  fecha_referencia date not null,
  objetivo numeric not null check (objetivo > 0),
  invalidacion numeric not null check (invalidacion > 0),
  fecha_limite date not null,
  confianza text not null default 'media' check (confianza in ('baja', 'media', 'alta')),
  estado text not null default 'abierta'
    check (estado in ('abierta', 'acertada', 'fallida', 'caducada')),
  fecha_resolucion date,
  precio_resolucion numeric check (precio_resolucion is null or precio_resolucion > 0),
  retorno_ticker numeric,
  retorno_spy numeric,
  creado timestamptz not null default now(),
  creado_por text not null default agente.actor(),
  actualizado_en timestamptz,
  actualizado_por text,
  -- Objetivo e invalidación a lados opuestos de la referencia: si no, no hay nada que puntuar.
  check ((objetivo > precio_referencia and invalidacion < precio_referencia)
      or (objetivo < precio_referencia and invalidacion > precio_referencia)),
  check ((estado = 'abierta') = (fecha_resolucion is null))
);
create index tesis_estado on agente.tesis (estado);
create index tesis_decision on agente.tesis (decision_id);
create index tesis_ticker on agente.tesis (ticker);

create trigger traza before update on agente.tesis
  for each row execute function agente.tocar_auditoria();

revoke all on agente.tesis from public;
