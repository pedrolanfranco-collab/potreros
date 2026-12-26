-- Deshace tenencia_tablas.sql, incluidos los datos cargados en gestion_tenencia.
begin;

drop table if exists public.gestion_tenencia;

-- Debe devolver null. Al caer la tabla se eliminan sus permisos y políticas.
select to_regclass('public.gestion_tenencia') as tabla_con_permisos;

commit;
