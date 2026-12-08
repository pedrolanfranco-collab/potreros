-- Recaravaneos (caravana perdida y reemplazada por otra con OTRO numero), 8/12/2026.
-- Una fila por recaravaneo cargado desde la app (PC o movil). Solo agrega: la anulacion es otra fila con `anula`
-- apuntando al id anulado (nada se borra ni se edita). La PC junta la historia bajo la caravana nueva y publica el
-- padron con la columna `caravanas_anteriores` (jsonb = [{"id8":"...","hasta":"aaaa-mm-dd","motivo":"..."}]).
-- Correr en el SQL Editor de Supabase ANTES de publicar la app que la usa (regla 11 de CLAUDE.md).
-- Aditivo e idempotente: se puede correr dos veces. Se deshace con recaravaneos_deshacer.sql.
--
--   id8_anterior / id8_nueva   ultimos 8 digitos de la caravana (normalizarCaravana() de la app)
--   ide_anterior / ide_nueva   los 15 digitos, si se tipearon completos
--   fecha                      fecha del hecho (dd/mm/aaaa en la app, date aca)
--   motivo                     "Perdió el botón", "Perdió la tarjeta", "Caravana rota" u "Otro"
--   snig_declarado             si se declaró al SNIG
--   anula                      id de la fila que anula (null = recaravaneo vigente)
-- La app inserta con la clave del campo (anon); anon solo lee y agrega. Nadie edita ni borra desde la app.

create table if not exists public.recaravaneos (
  id              text        primary key,
  establecimiento text        not null,
  id8_anterior    text        not null,
  ide_anterior    text,
  id8_nueva       text        not null,
  ide_nueva       text,
  fecha           date        not null,
  motivo          text,
  snig_declarado  boolean     default false,
  nota            text,
  dispositivo     text,
  usuario         text,
  anula           text        null,
  creado_en       timestamptz not null default now()
);

create index if not exists recaravaneos_est_anterior_idx on public.recaravaneos (establecimiento, id8_anterior);
create index if not exists recaravaneos_est_nueva_idx    on public.recaravaneos (establecimiento, id8_nueva);

alter table public.recaravaneos enable row level security;

drop policy if exists recaravaneos_select_clave on public.recaravaneos;
create policy recaravaneos_select_clave on public.recaravaneos
  for select to anon
  using (establecimiento = any ((select public.establecimientos_con_clave())::text[]));

drop policy if exists recaravaneos_insert_clave on public.recaravaneos;
create policy recaravaneos_insert_clave on public.recaravaneos
  for insert to anon
  with check (establecimiento = any ((select public.establecimientos_con_clave())::text[]));

-- Permisos de tabla (Fase 6: una tabla nueva en public no nace con permisos para la llave publica).
grant select, insert on table public.recaravaneos to anon;
-- Control de seguridad: sin UPDATE ni DELETE para anon ni authenticated.
revoke update, delete, truncate on table public.recaravaneos from anon, authenticated;

-- Columna nueva del padron: la escribe la PC con la clave privada. Aditiva (las apps viejas no la leen).
alter table public.animales_caravana add column if not exists caravanas_anteriores jsonb;
