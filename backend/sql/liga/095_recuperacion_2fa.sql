-- liga_095 · Recuperación del segundo factor por correo con espera de 3 días (E1 de la tarjeta
-- 20261226-producto-2fa-api-no-admin). Solo cuentas sin permiso de admin. Los tokens viajan una
-- vez en el enlace del correo; en la tabla solo queda su sha256 en hexadecimal.
-- Sin acceso directo del cliente a las escrituras: el backend escribe como sistema y el cliente
-- solo puede leer su propia fila (para la exportación de la cuenta). Reversión: drop table
-- liga.recuperaciones_2fa;
set lock_timeout = '5s'; set statement_timeout = '30s';

create table liga.recuperaciones_2fa (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users (id) on delete cascade,
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'cancelada', 'ejecutada', 'caducada')),
  creada_en timestamptz not null default now(),
  lista_en timestamptz not null default (now() + interval '3 days'),
  token_cancel_hash text,
  token_final_hash text,
  token_final_caduca_en timestamptz,
  aviso_listo_en timestamptz,
  ejecutada_en timestamptz,
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid() references auth.users (id) on delete set null,
  actualizado_en timestamptz,
  actualizado_por uuid references auth.users (id) on delete set null
);

-- Una sola solicitud pendiente por cuenta.
create unique index recuperaciones_2fa_una_pendiente
  on liga.recuperaciones_2fa (usuario_id) where estado = 'pendiente';
-- El trabajo de listo busca las pendientes cuya espera ya pasó y sin avisar.
create index recuperaciones_2fa_pendientes_listas
  on liga.recuperaciones_2fa (lista_en) where estado = 'pendiente' and aviso_listo_en is null;
create index recuperaciones_2fa_usuario_creada
  on liga.recuperaciones_2fa (usuario_id, creada_en);

create trigger traza before update on liga.recuperaciones_2fa
  for each row execute function liga.tocar_auditoria();

alter table liga.recuperaciones_2fa enable row level security;
revoke all on table liga.recuperaciones_2fa from public, anon, authenticated;
grant select on table liga.recuperaciones_2fa to authenticated;

create policy propio_lee on liga.recuperaciones_2fa
  for select to authenticated using (usuario_id = (select auth.uid()));
