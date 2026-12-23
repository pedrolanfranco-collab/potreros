-- Deshace proyeccion_tablas.sql, incluidos los datos cargados en las tres tablas.
begin;

drop function if exists public.gestion_proy_reemplazar_base(jsonb);
drop table if exists public.gestion_proy_saldo;
drop table if exists public.gestion_proy_linea;
drop table if exists public.gestion_proy_base;

commit;
