-- liga_076 · Cada miembro compite en una liga privada con una estrategia suya, elegida al entrar y
-- fija desde entonces. Si la borra, la fila queda sin estrategia y la liga vuelve a la elección
-- automática de antes. Unirse sin elegirla sigue valiendo para clientes que aún no la piden.
set lock_timeout = '5s'; set statement_timeout = '30s';

alter table liga.miembros_liga
  add column if not exists estrategia_id uuid references liga.estrategias (id) on delete set null;
create index if not exists ix_miembros_liga_estrategia on liga.miembros_liga (estrategia_id)
  where estrategia_id is not null;

-- Con qué puede entrar: suya, de usuario, visible y apuntada a la liga general.
create or replace function liga.estrategia_para_liga(p_usuario uuid, p_estrategia uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from liga.estrategias e
    where e.id = p_estrategia and e.dueno_id = p_usuario and e.tipo = 'usuario'
      and not e.oculta and e.estado in ('apuntada', 'jugando'));
$$;

create or replace function liga.unirse_liga(p_codigo text, p_estrategia uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  l liga.ligas_privadas;
  n integer;
begin
  if uid is null or not liga.authorize('liga.jugar') then
    raise exception 'Necesitas una cuenta activa' using errcode = '42501';
  end if;
  if not liga.estrategia_para_liga(uid, p_estrategia) then
    raise exception 'Elige una estrategia tuya apuntada a la liga' using errcode = 'P0001';
  end if;
  select * into l from liga.ligas_privadas
    where codigo = upper(btrim(p_codigo)) and not oculta for update;
  if not found then
    raise exception 'Ese código no es de ninguna liga' using errcode = 'P0002';
  end if;
  -- Quien ya estaba conserva la suya: la estrategia de una liga no se cambia.
  if exists (select 1 from liga.miembros_liga where liga_id = l.id and usuario_id = uid) then
    return l.id;
  end if;
  select count(*) into n from liga.miembros_liga where liga_id = l.id;
  if n >= l.cupo then
    raise exception 'La liga está completa (% de %)', n, l.cupo using errcode = '23514';
  end if;
  insert into liga.miembros_liga (liga_id, usuario_id, estrategia_id) values (l.id, uid, p_estrategia);
  return l.id;
end $$;

-- Al crear la liga el dueño entra sin estrategia (trigger `dueno_se_une`); la fija aquí, una vez.
create or replace function liga.fijar_estrategia_liga(p_liga uuid, p_estrategia uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null or not liga.estrategia_para_liga(uid, p_estrategia) then
    raise exception 'Elige una estrategia tuya apuntada a la liga' using errcode = 'P0001';
  end if;
  update liga.miembros_liga set estrategia_id = p_estrategia
    where liga_id = p_liga and usuario_id = uid and estrategia_id is null;
  if not found then
    raise exception 'Ya compites con una estrategia en esta liga' using errcode = '23505';
  end if;
end $$;

revoke execute on function liga.estrategia_para_liga(uuid, uuid) from public, anon, authenticated;
revoke execute on function liga.unirse_liga(text, uuid), liga.fijar_estrategia_liga(uuid, uuid)
  from public, anon;
grant execute on function liga.unirse_liga(text, uuid), liga.fijar_estrategia_liga(uuid, uuid)
  to authenticated;

-- Quien ya estaba en una liga queda con la estrategia que hasta hoy elegía la app: la mejor de la
-- temporada en curso; si no tiene puntos, la más antigua con cartera en esa temporada.
with temporada as (
  select id from liga.temporadas
  order by case estado when 'en_juego' then 0 when 'programada' then 1 else 2 end,
           case when estado = 'cerrada' then -id else id end
  limit 1
)
update liga.miembros_liga m set estrategia_id = s.id
from (
  select distinct on (m2.liga_id, m2.usuario_id) m2.liga_id, m2.usuario_id, e.id
  from liga.miembros_liga m2
  join liga.estrategias e on e.dueno_id = m2.usuario_id and e.tipo = 'usuario' and not e.oculta
  cross join temporada t
  left join liga.v_clasificacion c on c.estrategia_id = e.id and c.temporada_id = t.id
  where m2.estrategia_id is null
    and (c.estrategia_id is not null or exists (
      select 1 from liga.inscripciones i join liga.jornadas j on j.id = i.jornada_id
      where i.estrategia_id = e.id and j.temporada_id = t.id
        and i.estado in ('formada', 'cerrada')))
  order by m2.liga_id, m2.usuario_id, c.puntos desc nulls last, c.dif_sp desc nulls last,
           e.creada, e.id
) s
where m.liga_id = s.liga_id and m.usuario_id = s.usuario_id;
