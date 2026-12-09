-- liga_077 · Confirmar el boletín y el críptico se puede repetir. Antes, el segundo intento (cambiar de idioma
-- en la página vuelve a pedir la confirmación) devolvía falso aunque la suscripción estuviera confirmada. Ahora el
-- hash se conserva al confirmar y, si ya está confirmada, la respuesta es verdadera. La baja no cambia.
set lock_timeout = '5s'; set statement_timeout = '30s';

create or replace function blog.confirmar(p_hash text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update blog.suscriptores
    set estado = 'confirmado', confirmado_en = now(), alta_expira = null
    where hash_alta = p_hash and estado = 'pendiente' and alta_expira > now();
  if found then return true; end if;
  return exists (select 1 from blog.suscriptores where hash_alta = p_hash and estado = 'confirmado');
end;
$$;

create or replace function criptico.confirmar(p_hash text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update criptico.suscriptores
    set estado = 'confirmado', confirmado_en = now(), alta_expira = null
    where hash_alta = p_hash and estado = 'pendiente' and alta_expira > now();
  if found then return true; end if;
  return exists (select 1 from criptico.suscriptores where hash_alta = p_hash and estado = 'confirmado');
end;
$$;
