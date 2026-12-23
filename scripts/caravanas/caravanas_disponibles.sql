-- Caravanas disponibles: entregadas por el SNIG al productor y todavia SIN COLOCAR en ningun animal.
-- Las lee el Lector del baston en la PC de Pedro (repo privado lector-xrs2:
-- caravanas_disponibles.py, pantalla "Trabajar con entregas" del canal Productor, solo lectura) y
-- las sube con la clave privada (publicar_caravanas_disponibles.py). Las apps (anon) solo leen, y
-- solo con la clave del campo (mismo criterio que animales_caravana y faenas_inac, Fase 4).
--
-- Es una FOTO, no un registro de eventos: la PC agrega las nuevas y borra las que ya se colocaron,
-- por campo y propietario. propietario = nombre del baston (tenedores.csv), nunca el DICOSE.
-- Un DICOSE es por departamento: la misma caravana puede estar en dos campos (una fila por campo).
--
-- Aditivo (tabla nueva, no toca nada que exista). Correr ANTES de publicar el codigo que lo usa.
-- Transaccional e idempotente. Se deshace con caravanas_disponibles_deshacer.sql.

begin;

do $$
begin
  if to_regprocedure('public.establecimientos_permitidos()') is null then
    raise exception 'Falta public.establecimientos_permitidos(): correr primero la Fase 4';
  end if;
end $$;

create table if not exists public.caravanas_disponibles (
  establecimiento text        not null,
  caravana        text        not null check (caravana ~ '^[0-9]{8}$'),
  propietario     text        not null,
  operacion       text,
  caja            int,
  fecha_entrega   date,
  consultado_en   timestamptz,
  actualizado_en  timestamptz not null default now(),
  primary key (establecimiento, caravana)
);

comment on table public.caravanas_disponibles is
  'Caravanas entregadas por el SNIG y sin colocar (foto). La escribe la PC con la clave privada; las apps solo leen con la clave del campo.';

create index if not exists caravanas_disponibles_est_prop
  on public.caravanas_disponibles (establecimiento, propietario);

alter table public.caravanas_disponibles enable row level security;

drop policy if exists caravanas_disponibles_select_clave on public.caravanas_disponibles;
create policy caravanas_disponibles_select_clave on public.caravanas_disponibles
  for select to anon
  using (establecimiento = any ((select public.establecimientos_permitidos())::text[]));

-- Fase 6: una tabla nueva no nace con permisos para anon. Solo lectura.
revoke all on table public.caravanas_disponibles from anon, authenticated;
grant select on table public.caravanas_disponibles to anon;
grant select, insert, update, delete on table public.caravanas_disponibles to service_role;

-- Resultado: para anon, solo SELECT = true.
select 'anon ' || g.privilegio as que,
       has_table_privilege('anon', 'public.caravanas_disponibles', g.privilegio) as ok
from (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) as g(privilegio);

commit;
