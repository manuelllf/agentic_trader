-- agente_009 · Desglose de tokens y aciertos de caché en cada llamada al modelo.
set lock_timeout = '5s'; set statement_timeout = '30s';

alter table agente.llamadas_modelo
  add column if not exists prompt_tokens integer check (prompt_tokens >= 0),
  add column if not exists completion_tokens integer check (completion_tokens >= 0),
  add column if not exists cache_hit_tokens integer check (cache_hit_tokens >= 0);
