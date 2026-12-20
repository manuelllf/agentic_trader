-- agente_011 · Métricas de la foto de fundamentales en la copia del universo, para `screen_universe`.
-- Las filas existentes quedan con métricas vacías hasta el siguiente refresco.
set lock_timeout = '5s'; set statement_timeout = '30s';

alter table agente.universo
  add column if not exists metricas jsonb not null default '{}'::jsonb,
  add column if not exists per_trailing numeric;
