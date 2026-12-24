-- agente_015 · Fuentes leídas por el agente (noticias, web y SEC), con extracto y decisión.
-- decision_id se enlaza al guardar la decisión de la sesión (ejecucion_id); la traza audita el enlace.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table agente.fuentes (
  id bigint generated always as identity primary key,
  url text not null check (length(btrim(url)) between 1 and 4000),
  titulo text not null default '' check (length(titulo) <= 1000),
  tipo text not null check (tipo in ('noticia', 'web', 'sec')),
  ticker text check (ticker is null or ticker ~ '^[A-Z0-9.\-]{1,12}$'),
  leida timestamptz not null default now(),
  extracto text not null default '' check (length(extracto) <= 2000),
  decision_id bigint references agente.decisiones (id),
  ejecucion_id bigint references agente.ejecuciones (id),
  creado timestamptz not null default now(),
  creado_por text not null default agente.actor(),
  actualizado_en timestamptz,
  actualizado_por text
);
create index fuentes_leida on agente.fuentes (leida desc, id desc);
create index fuentes_decision on agente.fuentes (decision_id) where decision_id is not null;
create index fuentes_sin_decision on agente.fuentes (ejecucion_id) where decision_id is null;

create trigger traza before update on agente.fuentes
  for each row execute function agente.tocar_auditoria();

revoke all on agente.fuentes from public;
