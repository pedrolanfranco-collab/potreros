-- Habilita US$/ha/mes en instalaciones existentes antes de publicar Gestión v1.10.
begin;

alter table public.gestion_tenencia
  drop constraint if exists gestion_tenencia_precio_unidad_check,
  add constraint gestion_tenencia_precio_unidad_check
    check (precio_unidad in ('usd_ha_mes', 'usd_ha_anio', 'usd_mes', 'usd_anio'));

commit;

select pg_get_constraintdef(oid) as definicion
from pg_constraint
where conrelid = 'public.gestion_tenencia'::regclass
  and conname = 'gestion_tenencia_precio_unidad_check';
