-- liga_082 · Términos v7: privacidad sobre asistentes conectados y avisos por correo; todas las cuentas aceptan de nuevo.
create or replace function liga.version_terminos() returns text
language sql immutable set search_path = '' as $$
  select '7'::text;
$$;
revoke execute on function liga.version_terminos() from public, anon;
grant execute on function liga.version_terminos() to authenticated;
