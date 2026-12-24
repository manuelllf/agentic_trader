-- agente_016 · Chat privado entre el dueño y el agente: conversaciones abiertas por el dueño y mensajes.
-- El contexto lo calcula el código y el chat es de solo lectura: aquí solo viven las dos tablas.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table agente.conversaciones (
  id bigint generated always as identity primary key,
  titulo text not null default '' check (length(titulo) <= 200),
  creado timestamptz not null default now(),
  creado_por text not null default agente.actor(),
  actualizado_en timestamptz,
  actualizado_por text
);
create index conversaciones_recientes on agente.conversaciones
  (coalesce(actualizado_en, creado) desc, id desc);

create table agente.mensajes (
  id bigint generated always as identity primary key,
  conversacion_id bigint not null references agente.conversaciones (id) on delete cascade,
  papel text not null check (papel in ('dueno', 'agente')),
  contenido text not null check (length(btrim(contenido)) between 1 and 4000),
  creado timestamptz not null default now(),
  creado_por text not null default agente.actor(),
  actualizado_en timestamptz,
  actualizado_por text,
  check (papel <> 'dueno' or length(btrim(contenido)) <= 2000)
);
create index mensajes_conversacion on agente.mensajes (conversacion_id, id);

create trigger traza before update on agente.conversaciones
  for each row execute function agente.tocar_auditoria();
create trigger traza before update on agente.mensajes
  for each row execute function agente.tocar_auditoria();

revoke all on agente.conversaciones, agente.mensajes from public;
