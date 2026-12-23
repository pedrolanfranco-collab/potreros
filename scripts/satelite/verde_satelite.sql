-- Verde por satelite (Sentinel-2, indice NDVI): una fila por campo y por foto limpia, con la imagen ya pintada.
-- La escribe solo el script de la PC (scripts/satelite/bajar_verde.py) con la clave privada.
-- Las apps (anon) solo leen, y solo con la clave del campo (mismo criterio que crecimiento_pasto).
-- Aditivo: tabla nueva, no toca nada existente. Se deshace con verde_satelite_deshacer.sql.
-- Transaccional e idempotente (se puede correr dos veces).

begin;

do $$
begin
  if to_regprocedure('public.establecimientos_permitidos()') is null then
    raise exception 'Falta public.establecimientos_permitidos(): correr primero la Fase 4';
  end if;
end $$;

create table if not exists public.verde_satelite (
  establecimiento text        not null,
  fecha           date        not null,
  imagen          text        not null check (imagen like 'data:image/png;base64,%' and length(imagen) < 1500000),
  limites         jsonb       not null,
  potreros        jsonb       not null,
  nube            numeric     not null check (nube between 0 and 100),
  actualizado_en  timestamptz not null default now(),
  primary key (establecimiento, fecha)
);

comment on table public.verde_satelite is
  'Indice verde (NDVI) de Sentinel-2 por campo y fecha: imagen pintada (data URL), limites [[sur,oeste],[norte,este]] y resumen por potrero. La escribe la PC con la clave privada; las apps solo leen con la clave del campo.';

alter table public.verde_satelite enable row level security;

drop policy if exists verde_satelite_select_clave on public.verde_satelite;
create policy verde_satelite_select_clave on public.verde_satelite
  for select to anon
  using (establecimiento = any ((select public.establecimientos_permitidos())::text[]));

-- Fase 6: una tabla nueva no nace con permisos para anon. Solo lectura.
revoke all on table public.verde_satelite from anon, authenticated;
grant select on table public.verde_satelite to anon;
grant select, insert, update, delete on table public.verde_satelite to service_role;

-- Resultado: que puede hacer anon en la tabla nueva (tiene que decir solo SELECT).
select g.privilegio, has_table_privilege('anon', 'public.verde_satelite', g.privilegio) as permitido
from (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) as g(privilegio);

commit;
